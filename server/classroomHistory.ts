import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { entrySeconds } from '../shared/docket.ts';
import { begin, finishedBefore, fits, MAX_ATTEMPTS, MAX_PROGRESS_BYTES, report, reportCursor, type Attempt, type Progress } from '../shared/learning.ts';
import type { Lesson } from '../shared/lesson.ts';
import { transaction, type Db } from './db.ts';
import { readEntries } from './docket.ts';

type History = ReturnType<typeof report> & { finished?: boolean };
type Stored = History & { pageRevision?: number };
type Checkpoint = { progress: Progress; pageRevision?: number; revision?: number };
type Report = History & { sharedAt: number; next?: string; part?: { offset: number; total: number; revision: number } };

// Devices keep independent notebooks. Keep each device's order even when its clock moves back.
function combine(previous: Attempt[], incoming: Attempt[]) {
  const seen = new Map(previous.map((event, index) => [event.id, index]));
  const merged: Attempt[] = [];
  let cursor = 0;
  for (const event of incoming) {
    const index = seen.get(event.id);
    if (index !== undefined) {
      if (!isDeepStrictEqual(previous[index], event)) return null;
      while (cursor <= index) merged.push(previous[cursor++]);
      continue;
    }
    while (previous[cursor] && previous[cursor].at <= event.at) merged.push(previous[cursor++]);
    merged.push(event);
  }
  return merged.concat(previous.slice(cursor));
}

// Only compare device-local revisions when both bookmarks follow the same attempt.
function bookmark(old: Stored | null, { progress, pageRevision }: Checkpoint, last?: Attempt) {
  const current = progress.current;
  if (!old || last?.id !== old.attempts.at(-1)?.id) return { current, pageRevision };
  const previous = { current: old.current, pageRevision: old.pageRevision };
  if (last?.id !== progress.events.at(-1)?.id) return previous;
  if (old.pageRevision !== undefined || pageRevision !== undefined) {
    return (pageRevision ?? -1) > (old.pageRevision ?? -1) ? { current, pageRevision } : previous;
  }
  if (old.current === null || (current !== null && progress.queue.indexOf(current) <= progress.queue.indexOf(old.current))) return previous;
  return { current };
}

export const saveProgress = (db: Db, owner: string, checkpoint: Checkpoint) => transaction(db, () => {
  const { progress, revision } = checkpoint;
  const target = [owner, progress.lesson, progress.version];
  const row = db.prepare(`SELECT e.content, e.report_revision, r.value FROM editions e
    LEFT JOIN shared_reports r USING (user_id, lesson_id, version)
    WHERE e.user_id = ? AND e.lesson_id = ? AND e.version = ?`).get(...target);
  if (!row) return 404;
  if (revision !== undefined && revision !== row.report_revision) return 409;
  const lesson: Lesson = JSON.parse(String(row.content));
  if (!fits(lesson, progress)) return 422;
  const old: Stored | null = row.value ? JSON.parse(String(row.value)) : null;
  const events = old ? combine(old.attempts, progress.events) : progress.events;
  if (!events || (old && !fits(lesson, begin(lesson, events)))) return 409;
  const { current, pageRevision } = bookmark(old, checkpoint, events.at(-1));
  const finished = progress.current === null || finishedBefore(progress, lesson.steps.length) ||
    old?.finished === true || old?.current === null;
  // A legacy snapshot has no completion flag. Once the notebook syncs it is no longer a disposable snapshot.
  const synced = revision === undefined || old?.finished !== undefined;
  const value = JSON.stringify({ ...report(lesson, { ...progress, current, events }), finished: synced ? finished : undefined, pageRevision });
  if (value === row.value) return 204;
  db.prepare(`UPDATE editions SET report_revision = report_revision + 1
    WHERE user_id = ? AND lesson_id = ? AND version = ?`).run(...target);
  db.prepare(`INSERT INTO shared_reports (user_id, lesson_id, version, shared_at, value) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, lesson_id, version) DO UPDATE SET shared_at=excluded.shared_at, value=excluded.value`)
    .run(...target, Date.now(), value);
  return 204;
});

// Use the same stable scopes as TimedExercise, not editable titles or tags.
const clock = (scope: string) => createHash('sha256').update(scope).digest('hex').slice(0, 32);
const review = clock('review');
export function practiceTime(db: Db, owner: string) {
  const editions = db.prepare(`SELECT lesson_id AS lesson, version FROM editions WHERE user_id = ?`).all(owner);
  const lessons = new Map(editions.map(({ lesson, version }) => [clock(`assigned:${lesson}:${version}`), { lesson, version }]));
  const now = Date.now();
  return readEntries(db, owner).flatMap((entry) => {
    const key = /^class:([0-9a-f]{32}):[0-9a-f-]{36}$/.exec(entry.id)?.[1];
    if (!key || entry.status === 'removed' || entry.languages.length !== 1) return [];
    const lesson = lessons.get(key);
    if (lesson ? entry.activity !== 'lesson' : key !== review || entry.activity !== 'vocabulary') return [];
    return [{
      kind: lesson ? 'lesson' : 'review', ...lesson, day: entry.day, language: entry.languages[0].id,
      seconds: entrySeconds(entry, now), adjusted: entry.correction !== null,
      intervals: entry.intervals.map(({ startedAt, endedAt }) => ({ startedAt, endedAt })),
    }];
  });
}

// Reserve space for the continuation. Multi-device editions can exceed one upload.
const pageBytes = MAX_PROGRESS_BYTES - 128;
export function history(db: Db, owner: string, selector?: string) {
  let lesson = selector ?? null;
  let before = null;
  const continuation = reportCursor.exec(selector ?? '');
  const offset = Number(continuation?.[3] ?? 0);
  if (continuation) {
    before = Number(continuation[2]);
    const start = db.prepare('SELECT lesson_id FROM shared_reports WHERE user_id = ? AND rowid = ?').get(owner, before);
    if (!start) return [];
    lesson = continuation[1] === 'lesson' ? String(start.lesson_id) : null;
  }
  const rows = db.prepare(`SELECT r.rowid AS id, r.shared_at, r.value, e.report_revision FROM shared_reports r
    JOIN editions e USING (user_id, lesson_id, version) WHERE r.user_id = ? AND (? IS NULL OR r.lesson_id = ?)
    AND (? IS NULL OR r.rowid <= ?) ORDER BY r.rowid DESC`)
    .iterate(owner, lesson, lesson, before, before);
  const result: Report[] = [];
  let bytes = 2;
  for (const row of rows) {
    const cursor = `_${lesson ? 'lesson' : 'all'}-${row.id}`;
    bytes += Buffer.byteLength(String(row.value)) + 40;
    if (result.length && (result[0].part || bytes > pageBytes || result.length >= 100)) {
      result[result.length - 1].next = cursor;
      break;
    }
    const { pageRevision: _local, ...saved }: Stored = JSON.parse(String(row.value));
    const record: Report = { ...saved, sharedAt: Number(row.shared_at) };
    if (bytes > pageBytes || offset) {
      const revision = Number(row.report_revision);
      const total = saved.attempts.length;
      if (offset >= total || (offset && revision !== Number(continuation?.[4]))) return null;
      record.part = { offset, total, revision };
      let size = Math.min(total - offset, MAX_ATTEMPTS);
      record.attempts = saved.attempts.slice(offset, offset + size);
      while (Buffer.byteLength(JSON.stringify(record)) > pageBytes) {
        if (size === 1) throw new Error('A single attempt does not fit on a report page.');
        size = Math.floor(size / 2);
        record.attempts = record.attempts.slice(0, size);
      }
      if (offset + size < total) return [{ ...record, next: `${cursor}-${offset + size}-${revision}` }];
    }
    result.push(record);
  }
  return result;
}
