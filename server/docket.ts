import { z } from 'zod';
import {
  ACTIVITIES, applyOp, newEntry, Refused, renameFocuses, settle, type Docket, type DocketOp, type Entry, type OpResult,
} from '../shared/docket.ts';
import { transaction, type Db } from './db.ts';

export const id = z.string().min(1).max(80);
export const time = z.number().int().positive();
export const seconds = z.number().int().min(0).max(31_536_000);
export const tapIds = z.array(id).max(5000);
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}, 'Not a real date');
const tags = z.array(id).max(50).refine((all) => new Set(all).size === all.length, 'Repeated tag');
export const details = z.strictObject({
  activity: z.enum(ACTIVITIES),
  // Missing from older backups, and from devices that have not reloaded since tags arrived.
  tags: tags.default([]),
  title: z.string().max(200),
  note: z.string().max(5000),
  link: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2000)]),
  languages: z
    .array(z.strictObject({ id, weight: z.number().positive().finite() }))
    .min(1)
    .max(10)
    .refine((shares) => new Set(shares.map((share) => share.id)).size === shares.length, 'Repeated language'),
  day,
});

const op = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('start'), entryId: id, intervalId: id, at: time, stops: tapIds, details }),
  z.strictObject({ type: z.literal('resume'), entryId: id, intervalId: id, at: time, stops: tapIds }),
  z.strictObject({ type: z.literal('pause'), at: time, stops: tapIds }),
  z.strictObject({ type: z.literal('measure'), entryId: id, intervalId: id, startedAt: time, at: time, details }),
  z.strictObject({ type: z.literal('add'), entryId: id, at: time, seconds: seconds.min(1), details }),
  z.strictObject({
    type: z.literal('edit'),
    entryId: id,
    at: time,
    patch: details.partial().extend({
      // Without this, the default above would clear the tags on every edit that does not mention them.
      tags: tags.optional(),
      correction: z.strictObject({ seconds, taps: tapIds }).optional(),
    }),
  }),
  z.strictObject({ type: z.literal('remove'), entryId: id, at: time, stops: tapIds }),
  z.strictObject({ type: z.literal('restore'), entryId: id, at: time }),
  z.strictObject({ type: z.literal('file'), entryIds: z.array(id).min(1).max(500), at: time, stops: tapIds }),
]) satisfies z.ZodType<DocketOp>;

interface EntryRow {
  id: string;
  activity: Entry['activity'];
  tags: string;
  title: string;
  note: string;
  link: string;
  languages: string;
  day: string;
  created_at: number;
  filed_at: number | null;
  removed_at: number | null;
  correction: string | null;
  halts: string;
  chosen_at: string;
}
interface TapRow {
  id: string;
  entry_id: string;
  started_at: number;
  stopped_at: number | null;
}

export const docketVersion = (db: Db, userId: string): number =>
  (db.prepare('SELECT docket_version AS version FROM users WHERE id = ?').get(userId) as { version: number })
    .version;

export const readEntries = (db: Db, userId: string): Entry[] => {
  const rows = db
    .prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY created_at, id')
    .all(userId) as unknown as EntryRow[];
  const taps = db
    .prepare('SELECT id, entry_id, started_at, stopped_at FROM taps WHERE user_id = ? ORDER BY started_at, id')
    .all(userId) as unknown as TapRow[];
  const byEntry = Map.groupBy(taps, (tap) => tap.entry_id);
  return settle(rows.map((row) =>
    newEntry(row.id, {
      ...row, languages: JSON.parse(row.languages) as Entry['languages'], tags: JSON.parse(row.tags) as Entry['tags'],
    }, row.created_at, {
      filedAt: row.filed_at,
      removedAt: row.removed_at,
      correction: row.correction === null ? null : (JSON.parse(row.correction) as Entry['correction']),
      halts: JSON.parse(row.halts) as number[],
      chosenAt: JSON.parse(row.chosen_at) as Entry['chosenAt'],
      taps: (byEntry.get(row.id) ?? []).map((tap) => ({ id: tap.id, startedAt: tap.started_at, stoppedAt: tap.stopped_at })),
    }),
  ));
};

/** Removed entries are included so a device can still undo, and knows which clocks were stopped. */
export const readDocket = (db: Db, userId: string): Docket => ({
  version: docketVersion(db, userId),
  now: Date.now(),
  // A page opened before tags were renamed fails without the old field. It goes away when that page reloads.
  entries: readEntries(db, userId).map((entry) => ({ ...entry, focuses: [] })),
});

export const writeEntries = (db: Db, userId: string, changed: Entry[]): void => {
  const save = db.prepare(
    `INSERT INTO entries (user_id, id, activity, tags, title, note, link, languages, day, created_at, filed_at, removed_at, correction, halts, chosen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, id) DO UPDATE SET activity = excluded.activity, tags = excluded.tags, title = excluded.title, note = excluded.note,
       link = excluded.link, languages = excluded.languages, day = excluded.day, filed_at = excluded.filed_at,
       removed_at = excluded.removed_at, correction = excluded.correction, halts = excluded.halts, chosen_at = excluded.chosen_at`,
  );
  const saveTap = db.prepare(
    `INSERT INTO taps (user_id, id, entry_id, started_at, stopped_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, id) DO UPDATE SET stopped_at = excluded.stopped_at`,
  );
  for (const entry of changed) {
    save.run(
      userId, entry.id, entry.activity, JSON.stringify(entry.tags), entry.title, entry.note, entry.link, JSON.stringify(entry.languages),
      entry.day, entry.createdAt, entry.filedAt, entry.removedAt, entry.correction && JSON.stringify(entry.correction),
      JSON.stringify(entry.halts), JSON.stringify(entry.chosenAt),
    );
    for (const tap of entry.taps) saveTap.run(userId, tap.id, entry.id, tap.startedAt, tap.stoppedAt);
  }
};

const renamed = (candidate: unknown): unknown => {
  if (typeof candidate !== 'object' || candidate === null) return candidate;
  return {
    ...candidate,
    ...('details' in candidate && { details: renameFocuses(candidate.details) }),
    ...('patch' in candidate && { patch: renameFocuses(candidate.patch) }),
  };
};

/**
 * Apply queued operations in order. Each is all-or-nothing, and a refused one
 * reports back instead of blocking everything queued behind it.
 */
export const applyOps = (db: Db, userId: string, input: unknown[], now = Date.now()): OpResult[] =>
  // ponytail: rereads one learner's docket per batch. Load by date if anyone reaches tens of thousands of entries.
  transaction(db, () => {
    const before = readEntries(db, userId);
    let entries = before;
    const results = input.map((candidate, index): OpResult => {
      const parsed = op.safeParse(renamed(candidate));
      if (!parsed.success) return { ok: false, error: 'That change was not valid.' };
      try {
        // A fast clock cannot record the future, and one device's actions stay in order.
        entries = applyOp(entries, { ...parsed.data, at: Math.min(parsed.data.at, now - (input.length - 1 - index)) });
        return { ok: true };
      } catch (error) {
        if (error instanceof Refused) return { ok: false, error: error.message };
        throw error;
      }
    });
    const untouched = new Set(before);
    const changed = entries.filter((entry) => !untouched.has(entry));
    if (changed.length > 0) {
      writeEntries(db, userId, changed);
      db.prepare('UPDATE users SET docket_version = docket_version + 1 WHERE id = ?').run(userId);
    }
    return results;
  });
