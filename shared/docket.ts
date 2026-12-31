/** The docket: study entries made of timed intervals. Shared by server and client. */

export const ACTIVITIES = [
  'listening', 'watching', 'reading', 'playing', 'speaking', 'writing',
  'vocabulary', 'grammar', 'lesson', 'flashcards', 'pronunciation', 'other',
] as const;
export type Activity = (typeof ACTIVITIES)[number];
export type Direction = 'input' | 'output' | 'study';

export const directionOf = (activity: Activity): Direction => {
  if (activity === 'listening' || activity === 'watching' || activity === 'reading' || activity === 'playing') return 'input';
  if (activity === 'speaking' || activity === 'writing') return 'output';
  return 'study';
};

/**
 * One press of start or resume, exactly as it happened, in epoch milliseconds.
 * A null stop means the learner has not stopped it.
 */
export interface Tap {
  id: string;
  startedAt: number;
  stoppedAt: number | null;
}

/** A stretch of counted time, worked out from everyone's taps by settle. A null end is running. */
export interface Interval {
  /** The tap it came from. Another device's practice can split one tap into several stretches. */
  id: string;
  startedAt: number;
  endedAt: number | null;
}

/**
 * "This came to 15 minutes", said at a moment by someone who had seen these
 * taps. Time they had not seen, or that came later, is added to it.
 */
export interface Correction {
  seconds: number;
  at: number;
  taps: string[];
}

/** Weights are relative, so a 25/20 bilingual hour stays 25/20 after a correction. */
export interface LanguageShare {
  id: string;
  weight: number;
}

export interface EntryDetails {
  activity: Activity;
  /** Ids of the learner's own tags. Their names are in settings, by language. */
  tags: string[];
  title: string;
  note: string;
  /** Optional web address, or an empty string. */
  link: string;
  languages: LanguageShare[];
  /** Study date, YYYY-MM-DD. See studyDay. Chosen by the learner's device, never derived from UTC. */
  day: string;
}

/** Values where the learner's latest choice wins, however late an older one arrives. */
const CHOICES = ['activity', 'tags', 'title', 'note', 'link', 'languages', 'day', 'correction', 'removedAt'] as const;
type Choice = (typeof CHOICES)[number];

/** Tags were called focuses for an evening. Devices and backups from then still say so. */
export const renameFocuses = <Value,>(value: Value): Value => {
  if (typeof value !== 'object' || value === null || !('focuses' in value)) return value;
  const { focuses, ...rest } = value;
  return { tags: focuses, ...rest } as Value;
};

export interface Entry extends EntryDetails {
  id: string;
  createdAt: number;
  taps: Tap[];
  /** Moments the whole entry was stopped, by saving or removing it. */
  halts: number[];
  correction: Correction | null;
  /** When it was last saved or removed. Practice after that moment reopens it. */
  filedAt: number | null;
  removedAt: number | null;
  /** When each choice was made. */
  chosenAt: Partial<Record<Choice, number>>;
  /** Worked out by settle. */
  status: 'open' | 'filed' | 'removed';
  intervals: Interval[];
}

export interface Docket {
  version: number;
  /** Server time, so a device with a wrong clock still records the right minutes. */
  now: number;
  entries: Entry[];
}

/**
 * Something the learner did. Operations can arrive late, twice, or in a
 * different order from another device's, and the docket comes out the same.
 * `stops` names every clock the device knew about and meant to stop.
 */
export type DocketOp =
  | { type: 'start'; entryId: string; intervalId: string; at: number; stops: string[]; details: EntryDetails }
  | { type: 'resume'; entryId: string; intervalId: string; at: number; stops: string[] }
  | { type: 'pause'; at: number; stops: string[] }
  | { type: 'measure'; entryId: string; intervalId: string; startedAt: number; at: number; details: EntryDetails }
  | { type: 'add'; entryId: string; at: number; seconds: number; details: EntryDetails }
  | { type: 'edit'; entryId: string; at: number; patch: Partial<EntryDetails> & { correction?: Omit<Correction, 'at'> } }
  | { type: 'remove'; entryId: string; at: number; stops: string[] }
  | { type: 'restore'; entryId: string; at: number }
  | { type: 'file'; entryIds: string[]; at: number; stops: string[] };

type Unstamped<Op> = Op extends DocketOp ? Omit<Op, 'at' | 'stops'> & { at?: number } : never;
/** An operation before the device adds when it happened and what it stopped. */
export type Change = Unstamped<DocketOp>;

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

/** Every date in the month holding this day. */
export const monthOf = (day: string): string[] => {
  const first = `${day.slice(0, 7)}-01`;
  return Array.from({ length: 31 }, (_, index) => shiftDay(first, index)).filter((date) => date.startsWith(day.slice(0, 7)));
};

export const entrySeconds = ({ intervals, correction }: Pick<Entry, 'intervals' | 'correction'>, now: number): number => {
  const timed = intervals.reduce((total, { id, startedAt, endedAt }) => {
    const from = correction?.taps.includes(id) ? Math.max(startedAt, correction.at) : startedAt;
    return total + Math.max(0, (endedAt ?? now) - from) / 1000;
  }, 0);
  return Math.round(timed + (correction?.seconds ?? 0));
};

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

/**
 * When a tap's clock stopped, or Infinity while it runs. Starting the same
 * entry again replaces a clock nobody stopped, but never shortens a real stop.
 */
const endOf = (tap: Tap, { halts, taps }: Entry): number => {
  const stop = Math.min(tap.stoppedAt ?? Infinity, ...halts.filter((at) => at >= tap.startedAt));
  return stop < Infinity
    ? Math.max(tap.startedAt, stop)
    : Math.min(Infinity, ...taps.map((other) => other.startedAt).filter((at) => at > tap.startedAt));
};

const statusOf = ({ taps, filedAt, removedAt }: Entry): Entry['status'] => {
  const last = Math.max(0, ...taps.map((tap) => tap.startedAt));
  if (removedAt !== null && removedAt >= last) return 'removed';
  return filedAt !== null && filedAt >= last ? 'filed' : 'open';
};

/**
 * Work out status and counted time from the taps. Where two devices overlap,
 * the clock started last has the minute and the other keeps what is left, so
 * no minute counts twice and at most one clock runs. Entries that did not
 * change keep their identity.
 */
export const settle = (entries: readonly Entry[]): Entry[] => {
  const status = new Map(entries.map((entry) => [entry, statusOf(entry)]));
  const counted = new Map(entries.map((entry) => [entry, [] as Interval[]]));
  const spans = entries
    .filter((entry) => status.get(entry) !== 'removed')
    .flatMap((entry) => entry.taps.map((tap) => ({ entry, id: tap.id, start: tap.startedAt, end: endOf(tap, entry) })))
    .filter((span) => span.end > span.start)
    .sort((a, b) => b.start - a.start || (a.id < b.id ? 1 : -1));
  /** Time already taken by later starts, earliest on top. */
  const taken: { start: number; end: number }[] = [];
  for (const { entry, id, start, end } of spans) {
    const own = counted.get(entry)!;
    const count = (from: number, to: number): void => {
      if (to > from) own.push({ id, startedAt: from, endedAt: to === Infinity ? null : to });
    };
    let from = start;
    for (let next = taken.at(-1); next && next.start < end; next = taken.at(-1)) {
      count(from, next.start);
      from = Math.max(from, next.end);
      taken.pop();
    }
    count(from, end);
    taken.push({ start, end: Math.max(from, end) });
  }
  return entries.map((entry) => {
    const intervals = counted.get(entry)!.sort((a, b) => a.startedAt - b.startedAt);
    const same =
      status.get(entry) === entry.status &&
      intervals.length === entry.intervals.length &&
      intervals.every(({ id, startedAt, endedAt }, index) => {
        const old = entry.intervals[index];
        return id === old.id && startedAt === old.startedAt && endedAt === old.endedAt;
      });
    return same ? entry : { ...entry, status: status.get(entry)!, intervals };
  });
};

/** The same docket with every clock stopped by this moment, for a copy that will be opened later. */
export const stopped = (entries: readonly Entry[], at: number): Entry[] =>
  settle(entries.map((entry) => ({
    ...entry,
    halts: [],
    taps: entry.taps.map((tap) => ({ ...tap, stoppedAt: Math.max(tap.startedAt, Math.min(endOf(tap, entry), at)) })),
  })));

export const newEntry = (
  id: string,
  // A device that has not reloaded since tags arrived leaves them out.
  { activity, tags = [], title, note, link, languages, day }: Omit<EntryDetails, 'tags'> & Partial<EntryDetails>,
  createdAt: number,
  known: Partial<Entry> = {},
): Entry => ({
  id, activity, tags, title: title.trim(), note, link, languages, day, createdAt,
  taps: [], halts: [], correction: null, filedAt: null, removedAt: null, chosenAt: {}, status: 'open', intervals: [], ...known,
});

/** Entries whose choices were all made now, so older edits still in flight cannot undo them. */
export const chosenNow = (entries: readonly Entry[], at: number): Entry[] =>
  entries.map((entry) => ({ ...entry, chosenAt: Object.fromEntries(CHOICES.map((choice) => [choice, at])) }));

/** The one set of docket rules. The browser runs it to respond at once and work offline; the server's answer wins. */
export const applyOp = (entries: readonly Entry[], op: DocketOp): Entry[] => {
  const find = (id: string): Entry => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) throw new Refused('That entry no longer exists.');
    return entry;
  };
  const known = (id: string): boolean => entries.some((entry) => entry.id === id);
  const update = (ids: string[], change: (entry: Entry) => Partial<Entry>): Entry[] =>
    entries.map((entry) => (ids.includes(entry.id) ? { ...entry, ...change(entry) } : entry));
  /** Of two stops for one clock, the earlier is when the learner really stopped. */
  const finish = (next: readonly Entry[], stops: string[] = []): Entry[] =>
    settle(next.map((entry) =>
      entry.taps.some((tap) => stops.includes(tap.id) && (tap.stoppedAt ?? Infinity) > op.at)
        ? {
            ...entry,
            taps: entry.taps.map((tap) =>
              stops.includes(tap.id) ? { ...tap, stoppedAt: Math.min(tap.stoppedAt ?? Infinity, op.at) } : tap),
          }
        : entry,
    ));
  const tap = (intervalId: string): Tap => ({ id: intervalId, startedAt: op.at, stoppedAt: null });
  const choose = (entry: Entry, values: Partial<Pick<Entry, Choice>>): Partial<Entry> => {
    const newer = Object.entries(values).filter(
      ([choice, value]) => value !== undefined && op.at >= (entry.chosenAt[choice as Choice] ?? 0),
    );
    return {
      ...Object.fromEntries(newer),
      chosenAt: { ...entry.chosenAt, ...Object.fromEntries(newer.map(([choice]) => [choice, op.at])) },
    };
  };
  const halted = (entry: Entry): number[] => [...new Set([...entry.halts, op.at])].sort((a, b) => a - b);

  switch (op.type) {
    case 'start':
      return known(op.entryId)
        ? finish(entries, op.stops)
        : finish([...entries, newEntry(op.entryId, op.details, op.at, { taps: [tap(op.intervalId)] })], op.stops);
    case 'resume':
      find(op.entryId);
      return entries.some((entry) => entry.taps.some(({ id }) => id === op.intervalId))
        ? finish(entries, op.stops)
        : finish(update([op.entryId], (entry) => ({ taps: [...entry.taps, tap(op.intervalId)] })), op.stops);
    case 'pause':
      return finish(entries, op.stops);
    case 'measure': {
      // Classroom sends only time already spent. A crash cannot leave a clock ticking.
      if (op.at <= op.startedAt) return [...entries];
      const row = entries.find((entry) => entry.id === op.entryId);
      const previous = row?.taps.find(({ id }) => id === op.intervalId);
      if (previous) {
        if (previous.startedAt !== op.startedAt || previous.stoppedAt === null) throw new Refused('That stretch has changed.');
        if (previous.stoppedAt >= op.at) return [...entries];
        // Keep the original start so a checkpoint cannot take time from another clock started later.
        return settle(update([op.entryId], (entry) => ({
          taps: entry.taps.map((one) => one === previous ? { ...one, stoppedAt: op.at } : one),
        })));
      }
      if (entries.some((entry) => entry.taps.some(({ id }) => id === op.intervalId))) throw new Refused('That stretch already exists.');
      const measured = { id: op.intervalId, startedAt: op.startedAt, stoppedAt: op.at };
      return settle(row ? update([row.id], (entry) => ({ taps: [...entry.taps, measured] })) :
        [...entries, newEntry(op.entryId, op.details, op.startedAt, { taps: [measured] })]);
    }
    case 'add':
      return known(op.entryId)
        ? [...entries]
        : settle([...entries, newEntry(op.entryId, op.details, op.at, { correction: { seconds: op.seconds, at: op.at, taps: [] } })]);
    case 'edit': {
      const { correction, title, ...rest } = op.patch;
      find(op.entryId);
      return settle(update([op.entryId], (entry) =>
        choose(entry, { ...rest, title: title?.trim(), correction: correction && { ...correction, at: op.at } })));
    }
    case 'remove':
      find(op.entryId);
      return finish(update([op.entryId], (entry) => ({ ...choose(entry, { removedAt: op.at }), halts: halted(entry) })), op.stops);
    case 'restore':
      find(op.entryId);
      return settle(update([op.entryId], (entry) => choose(entry, { removedAt: null })));
    case 'file':
      op.entryIds.forEach(find);
      return finish(
        update(op.entryIds, (entry) => ({ filedAt: Math.max(entry.filedAt ?? 0, op.at), halts: halted(entry) })), op.stops,
      );
  }
};

/** The latest moment anything here happened. A device's next action must come after what it has seen. */
export const latest = (entries: readonly Entry[]): number =>
  entries.reduce(
    (max, entry) => Math.max(
      max, entry.createdAt, ...entry.halts, ...Object.values(entry.chosenAt),
      ...entry.taps.flatMap((tap) => [tap.startedAt, tap.stoppedAt ?? 0]),
    ),
    0,
  );

/** Record when a change happened and which clocks it stops, from what this device can see. */
export const stamp = (entries: readonly Entry[], change: Change, at: number): DocketOp => {
  const live = entries.flatMap((entry) => entry.taps.filter((tap) => endOf(tap, entry) === Infinity).map((tap) => tap.id));
  const running = entries.find((entry) => runningInterval(entry))?.id;
  const moment = change.at ?? at;
  switch (change.type) {
    case 'start': case 'resume': case 'pause':
      return { ...change, at: moment, stops: live };
    // Putting away the running entry means nothing should run. Any other leaves the clock alone.
    case 'remove':
      return { ...change, at: moment, stops: change.entryId === running ? live : [] };
    case 'file':
      return { ...change, at: moment, stops: running && change.entryIds.includes(running) ? live : [] };
    default:
      return { ...change, at: moment };
  }
};

export interface Exercise {
  /** Same lesson edition or vocabulary review, independent of any title edits. */
  key: string;
  title: string;
  activity: 'lesson' | 'vocabulary';
  language: string;
  tags: readonly string[];
}

export const EXERCISE_CHECKPOINT = 10_000;
const EXERCISE_IDLE = 5 * 60_000;

/** One session, possibly several visible stretches. Only the initial Start can pause a different task. */
export const timeExercise = (store: {
  now: () => number; getView: () => { entries: Entry[] }; send: (change: Change) => void;
}, exercise: Exercise) => {
  const entries = store.getView().entries;
  const start = Math.max(store.now(), latest(entries) + 1);
  const day = studyDay(start);
  const { key, title, activity, language, tags } = exercise;
  const details = { title, activity, day, languages: [{ id: language, weight: 1 }], tags: [...tags], note: '', link: '' };
  const prefix = `class:${key}:`;
  const matches = (entry: Entry) => entry.id.startsWith(prefix) && entry.day === day && entry.status === 'open' &&
    entry.languages.length === 1 && entry.languages[0].id === language && entry.activity === activity &&
    entry.tags.length === tags.length && tags.every((id) => entry.tags.includes(id));
  const newId = () => `${prefix}${crypto.randomUUID()}`;
  const same = entries.findLast(matches);
  let entryId = same?.id ?? newId();
  if (entries.some(runningInterval)) store.send({ type: 'pause', at: start });

  let last = start;
  let idleAt = start + EXERCISE_IDLE;
  let shown = true;
  const mine = new Set<string>();
  const beginStretch = () => {
    const intervalId = crypto.randomUUID();
    mine.add(intervalId);
    return { startedAt: last, intervalId };
  };
  let stretch: ReturnType<typeof beginStretch> | null = beginStretch();
  let retired = false;
  let recorded = !!same;
  return (visible: boolean, interaction = false) => {
    if (retired) return;
    const now = store.now();
    const suspended = now - last > 2 * EXERCISE_CHECKPOINT;
    if (interaction && stretch && !suspended && now < idleAt) {
      idleAt = now + EXERCISE_IDLE;
      return;
    }
    const current = store.getView().entries;
    const row = current.find((entry) => entry.id === entryId);
    if (recorded && (!row || row.status === 'removed')) { retired = true; return; }
    if (row && !matches(row)) {
      // The learner saved the day or reassigned this row elsewhere. Leave their work intact.
      const replacement = current.findLast(matches);
      entryId = replacement?.id ?? newId();
      recorded = !!replacement;
      if (stretch) stretch = beginStretch();
    }
    // A switch while hidden, including a timer started and stopped elsewhere, wins on return.
    let takeover = Infinity;
    for (const entry of current) for (const tap of entry.taps) {
      if (tap.startedAt >= start && !mine.has(tap.id)) takeover = Math.min(takeover, tap.startedAt);
    }
    retired = takeover < Infinity;
    // Two missed checkpoints mean the page was suspended. Don't bill the gap when it wakes up.
    const waking = suspended && !!stretch;
    if (suspended) stretch = null;
    const at = Math.min(now, takeover, idleAt);
    if (stretch && at > last) {
      store.send({ type: 'measure', entryId, ...stretch, at, details });
      recorded = true;
    }
    last = Math.max(last, now);
    if (!visible || now >= idleAt) stretch = null;
    if (visible && (!shown || waking || interaction)) idleAt = now + EXERCISE_IDLE;
    shown = visible;
    if (visible && !stretch && !retired && now < idleAt) stretch = beginStretch();
  };
};
