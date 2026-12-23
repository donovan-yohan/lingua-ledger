/** The docket: study entries made of timed intervals. Shared by server and client. */

export const ACTIVITIES = [
  'listening', 'watching', 'reading', 'speaking', 'writing',
  'vocabulary', 'grammar', 'lesson', 'flashcards', 'pronunciation', 'other',
] as const;
export type Activity = (typeof ACTIVITIES)[number];
export type Direction = 'input' | 'output' | 'study';

export const directionOf = (activity: Activity): Direction => {
  if (activity === 'listening' || activity === 'watching' || activity === 'reading') return 'input';
  if (activity === 'speaking' || activity === 'writing') return 'output';
  return 'study';
};

/** Epoch milliseconds. A null end means the clock is running. */
export interface Interval {
  id: string;
  startedAt: number;
  endedAt: number | null;
}

/** Weights are relative, so a 25/20 bilingual hour stays 25/20 after a correction. */
export interface LanguageShare {
  id: string;
  weight: number;
}

export interface EntryDetails {
  activity: Activity;
  title: string;
  note: string;
  /** Optional web address, or an empty string. */
  link: string;
  languages: LanguageShare[];
  /** Study date, YYYY-MM-DD. See studyDay. Chosen by the learner's device, never derived from UTC. */
  day: string;
}

export interface Entry extends EntryDetails {
  id: string;
  status: 'open' | 'filed';
  /** Correction added to the timed intervals. A hand-written entry has only this. */
  adjustSeconds: number;
  intervals: Interval[];
  createdAt: number;
  filedAt: number | null;
  /** Kept so a late, repeated action cannot bring a removed entry back. */
  removedAt: number | null;
}

export interface Docket {
  version: number;
  /** Server time, so a device with a wrong clock still records the right minutes. */
  now: number;
  entries: Entry[];
}

/** Every operation can be sent again safely: ids are made by the client. */
export type DocketOp =
  | { type: 'start'; entryId: string; intervalId: string; at: number; details: EntryDetails }
  | { type: 'resume'; entryId: string; intervalId: string; at: number }
  | { type: 'pause'; intervalId: string; at: number }
  | { type: 'trim'; intervalId: string; endedAt: number }
  | { type: 'add'; entryId: string; seconds: number; details: EntryDetails }
  | { type: 'edit'; entryId: string; patch: Partial<EntryDetails> & { adjustSeconds?: number } }
  | { type: 'remove'; entryId: string; at: number }
  | { type: 'restore'; entryId: string }
  | { type: 'file'; entryIds: string[]; at: number };

export interface OpResult {
  ok: boolean;
  error?: string;
}

/** A new study day begins at 4 am, so practice after midnight still belongs to that evening. */
export const DAY_STARTS_AT_HOUR = 4;

const dateKey = (date: Date): string =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

export const studyDay = (at: number): string => {
  const date = new Date(at);
  date.setHours(date.getHours() - DAY_STARTS_AT_HOUR);
  return dateKey(date);
};

/** Calendar arithmetic at noon, clear of daylight-saving changes. */
export const shiftDay = (day: string, by: number): string => {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + by);
  return dateKey(date);
};

export const weekOf = (day: string, weekStartsOn: 0 | 1): string[] => {
  const weekday = new Date(`${day}T12:00:00`).getDay();
  const first = shiftDay(day, -((weekday - weekStartsOn + 7) % 7));
  return Array.from({ length: 7 }, (_, index) => shiftDay(first, index));
};

export const timedSeconds = (entry: Pick<Entry, 'intervals'>, now: number): number =>
  entry.intervals.reduce(
    (total, interval) => total + Math.max(0, (interval.endedAt ?? now) - interval.startedAt) / 1000,
    0,
  );

export const entrySeconds = (
  entry: Pick<Entry, 'intervals' | 'adjustSeconds'>,
  now: number,
): number => Math.max(0, Math.round(timedSeconds(entry, now) + entry.adjustSeconds));

export const runningInterval = (entry: Pick<Entry, 'intervals'>): Interval | undefined =>
  entry.intervals.find((interval) => interval.endedAt === null);

/** Time credited to one language, or the real elapsed time for all of them. */
export const creditedSeconds = (entry: Entry, languageId: string | 'all', now: number): number => {
  if (languageId === 'all') return entrySeconds(entry, now);
  const total = entry.languages.reduce((sum, share) => sum + share.weight, 0);
  const own = entry.languages.find((share) => share.id === languageId)?.weight ?? 0;
  return total > 0 ? (entrySeconds(entry, now) * own) / total : 0;
};

export interface Totals {
  input: number;
  output: number;
  study: number;
  total: number;
}

export const totalsFor = (entries: readonly Entry[], languageId: string | 'all', now: number): Totals =>
  entries.reduce<Totals>(
    (sums, entry) => {
      const seconds = creditedSeconds(entry, languageId, now);
      const direction = directionOf(entry.activity);
      return { ...sums, [direction]: sums[direction] + seconds, total: sums.total + seconds };
    },
    { input: 0, output: 0, study: 0, total: 0 },
  );

/** A refusal the learner can act on. Anything else is a fault. */
export class Refused extends Error {}

const allIntervals = (entries: readonly Entry[]): Interval[] => entries.flatMap((entry) => entry.intervals);

const stopClock = (entries: readonly Entry[], at: number, matches: (interval: Interval, entry: Entry) => boolean): Entry[] =>
  entries.map((entry) => {
    const running = runningInterval(entry);
    if (!running || !matches(running, entry)) return entry;
    const endedAt = Math.max(running.startedAt, at);
    return {
      ...entry,
      intervals: entry.intervals.map((interval) => (interval === running ? { ...interval, endedAt } : interval)),
    };
  });

const startClock = (entries: readonly Entry[], entryId: string, intervalId: string, requestedAt: number): Entry[] => {
  const known = allIntervals(entries);
  const owner = entries.find((entry) => entry.id === entryId);
  if (owner?.status !== 'open' || owner.removedAt !== null || runningInterval(owner) || known.some((interval) => interval.id === intervalId)) return [...entries];

  let at = requestedAt;
  const next = stopClock(entries, at, (interval) => interval.startedAt <= at);
  // Each minute counts once, even when an offline device reports late: begin
  // after whatever already covers this moment and stop where the next begins.
  const others = allIntervals(next).sort((left, right) => left.startedAt - right.startedAt);
  for (const other of others) {
    if (other.startedAt <= at && other.endedAt !== null && other.endedAt > at) at = other.endedAt;
  }
  const endedAt = others.find((other) => other.startedAt > at)?.startedAt ?? null;
  return next.map((entry) =>
    entry.id === entryId
      ? {
          ...entry,
          intervals: [...entry.intervals, { id: intervalId, startedAt: at, endedAt }].sort(
            (left, right) => left.startedAt - right.startedAt,
          ),
        }
      : entry,
  );
};

const createEntry = (entries: readonly Entry[], id: string, details: EntryDetails, adjustSeconds: number, createdAt: number): Entry[] =>
  entries.some((entry) => entry.id === id)
    ? [...entries]
    : [
        ...entries,
        { ...details, title: details.title.trim(), id, status: 'open', adjustSeconds, intervals: [], createdAt, filedAt: null, removedAt: null },
      ];

/**
 * The one set of docket rules. The browser runs it to respond at once and work
 * offline; the server runs it again and its answer wins. Entries that did not
 * change keep their identity.
 */
export const applyOp = (entries: readonly Entry[], op: DocketOp, now: number): Entry[] => {
  /** A device may deliver an old action late, but never one from the future. */
  const past = (at: number): number => Math.min(at, now);
  const find = (id: string): Entry => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) throw new Refused('That entry no longer exists.');
    return entry;
  };
  const update = (from: readonly Entry[], id: string, patch: Partial<Entry>): Entry[] =>
    from.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry));

  switch (op.type) {
    case 'start':
      return startClock(
        createEntry(entries, op.entryId, op.details, 0, past(op.at)), op.entryId, op.intervalId, past(op.at),
      );
    case 'resume': {
      const entry = find(op.entryId);
      if (entry.removedAt !== null) throw new Refused('That entry was removed.');
      if (entry.status === 'filed') {
        if (entry.intervals.some((interval) => interval.id === op.intervalId)) return [...entries];
        throw new Refused('That entry is already saved. Start a new one.');
      }
      return startClock(entries, op.entryId, op.intervalId, past(op.at));
    }
    case 'pause':
      return stopClock(entries, past(op.at), (interval) => interval.id === op.intervalId);
    case 'trim':
      return entries.map((entry) => {
        const target = entry.intervals.find((interval) => interval.id === op.intervalId);
        if (!target || entry.removedAt !== null) return entry;
        const endedAt = Math.max(target.startedAt, Math.min(op.endedAt, target.endedAt ?? now));
        return {
          ...entry,
          intervals: entry.intervals.map((interval) => (interval === target ? { ...interval, endedAt } : interval)),
        };
      });
    case 'add':
      return createEntry(entries, op.entryId, op.details, op.seconds, now);
    case 'edit':
      return update(entries, find(op.entryId).id, {
        ...op.patch,
        ...(op.patch.title === undefined ? {} : { title: op.patch.title.trim() }),
      });
    case 'remove':
      if (find(op.entryId).removedAt !== null) return [...entries];
      return update(stopClock(entries, past(op.at), (_, entry) => entry.id === op.entryId), op.entryId, { removedAt: now });
    case 'restore':
      return update(entries, find(op.entryId).id, { removedAt: null });
    case 'file': {
      const ids = new Set(op.entryIds);
      op.entryIds.forEach(find);
      return stopClock(entries, past(op.at), (_, entry) => ids.has(entry.id)).map((entry) =>
        ids.has(entry.id) && entry.status === 'open' && entry.removedAt === null
          ? { ...entry, status: 'filed', filedAt: now }
          : entry,
      );
    }
  }
};
