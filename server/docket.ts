import { z } from 'zod';
import {
  ACTIVITIES, applyOp, Refused, type Docket, type DocketOp, type Entry, type OpResult,
} from '../shared/docket.ts';
import { transaction, type Db } from './db.ts';

export const id = z.string().min(1).max(80);
export const time = z.number().int().positive();
export const seconds = z.number().int().min(-31_536_000).max(31_536_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}, 'Not a real date');
export const details = z.strictObject({
  activity: z.enum(ACTIVITIES),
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
  z.strictObject({ type: z.literal('start'), entryId: id, intervalId: id, at: time, details }),
  z.strictObject({ type: z.literal('resume'), entryId: id, intervalId: id, at: time }),
  z.strictObject({ type: z.literal('pause'), intervalId: id, at: time }),
  z.strictObject({ type: z.literal('add'), entryId: id, seconds: seconds.min(1), details }),
  z.strictObject({
    type: z.literal('edit'),
    entryId: id,
    patch: details.partial().extend({ adjustSeconds: seconds.optional() }),
  }),
  z.strictObject({ type: z.literal('remove'), entryId: id, at: time }),
  z.strictObject({ type: z.literal('restore'), entryId: id }),
  z.strictObject({ type: z.literal('file'), entryIds: z.array(id).min(1).max(500), at: time }),
]) satisfies z.ZodType<DocketOp>;

interface EntryRow {
  id: string;
  activity: Entry['activity'];
  title: string;
  note: string;
  link: string;
  languages: string;
  day: string;
  adjust_seconds: number;
  created_at: number;
  filed_at: number | null;
  removed_at: number | null;
}
interface IntervalRow {
  id: string;
  entry_id: string;
  started_at: number;
  ended_at: number | null;
  provisional: number;
}

export const docketVersion = (db: Db, userId: string): number =>
  (db.prepare('SELECT docket_version AS version FROM users WHERE id = ?').get(userId) as { version: number })
    .version;

export const readEntries = (db: Db, userId: string): Entry[] => {
  const rows = db
    .prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY created_at, id')
    .all(userId) as unknown as EntryRow[];
  const intervals = db
    .prepare('SELECT id, entry_id, started_at, ended_at, provisional FROM intervals WHERE user_id = ? ORDER BY started_at, id')
    .all(userId) as unknown as IntervalRow[];
  const byEntry = Map.groupBy(intervals, (interval) => interval.entry_id);
  return rows.map((row) => ({
    id: row.id,
    activity: row.activity,
    title: row.title,
    note: row.note,
    link: row.link,
    languages: JSON.parse(row.languages) as Entry['languages'],
    day: row.day,
    status: row.filed_at === null ? 'open' : 'filed',
    adjustSeconds: row.adjust_seconds,
    createdAt: row.created_at,
    filedAt: row.filed_at,
    removedAt: row.removed_at,
    intervals: (byEntry.get(row.id) ?? []).map((interval) => ({
      id: interval.id,
      startedAt: interval.started_at,
      endedAt: interval.ended_at,
      provisional: interval.provisional === 1,
    })),
  }));
};

export const readDocket = (db: Db, userId: string): Docket => ({
  version: docketVersion(db, userId),
  now: Date.now(),
  entries: readEntries(db, userId).filter((entry) => entry.removedAt === null),
});

export const writeEntries = (db: Db, userId: string, changed: Entry[]): void => {
  const save = db.prepare(
    `INSERT INTO entries (user_id, id, activity, title, note, link, languages, day, adjust_seconds, created_at, filed_at, removed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, id) DO UPDATE SET activity = excluded.activity, title = excluded.title, note = excluded.note,
       link = excluded.link, languages = excluded.languages, day = excluded.day,
       adjust_seconds = excluded.adjust_seconds, filed_at = excluded.filed_at, removed_at = excluded.removed_at`,
  );
  const clear = db.prepare('DELETE FROM intervals WHERE user_id = ? AND entry_id = ?');
  const insert = db.prepare('INSERT INTO intervals (user_id, id, entry_id, started_at, ended_at, provisional) VALUES (?, ?, ?, ?, ?, ?)');
  for (const entry of changed) {
    save.run(
      userId, entry.id, entry.activity, entry.title, entry.note, entry.link, JSON.stringify(entry.languages),
      entry.day, entry.adjustSeconds, entry.createdAt, entry.filedAt, entry.removedAt,
    );
    clear.run(userId, entry.id);
  }
  // Separate pass: the clock being stopped must leave before the new one arrives.
  for (const entry of changed) {
    for (const interval of entry.intervals) {
      insert.run(userId, interval.id, entry.id, interval.startedAt, interval.endedAt, Number(interval.provisional));
    }
  }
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
    const results = input.map((candidate): OpResult => {
      const parsed = op.safeParse(candidate);
      if (!parsed.success) return { ok: false, error: 'That change was not valid.' };
      try {
        entries = applyOp(entries, parsed.data, now);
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
