import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { entrySeconds } from '../shared/docket.ts';
import { begin, finishedBefore, fits, MAX_PROGRESS_BYTES, report, type Attempt, type Progress } from '../shared/learning.ts';
import type { Lesson } from '../shared/lesson.ts';
import { transaction, type Db } from './db.ts';
import { readEntries } from './docket.ts';

type History = ReturnType<typeof report> & { finished?: boolean };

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

export const saveProgress = (db: Db, owner: string, progress: Progress, revision?: number) => transaction(db, () => {
  const target = [owner, progress.lesson, progress.version];
  const row = db.prepare(`SELECT e.content, e.report_revision, r.value FROM editions e
    LEFT JOIN shared_reports r USING (user_id, lesson_id, version)
    WHERE e.user_id = ? AND e.lesson_id = ? AND e.version = ?`).get(...target);
  if (!row) return 404;
  if (revision !== undefined && revision !== row.report_revision) return 409;
  const lesson: Lesson = JSON.parse(String(row.content));
  if (!fits(lesson, progress)) return 422;
  const old: History | null = row.value ? JSON.parse(String(row.value)) : null;
  const events = old ? combine(old.attempts, progress.events) : progress.events;
  if (!events || (old && !fits(lesson, begin(lesson, events)))) return 409;
  const last = events.at(-1);
  const latest = !old || (last && last.id !== old.attempts.at(-1)?.id);
  const finished = progress.current === null || finishedBefore(progress, lesson.steps.length) ||
    old?.finished === true || old?.current === null;
  // Next moves the bookmark without adding an answer. A redelivered answer must not undo Next.
  let current = progress.current;
  if (!latest && (last?.id !== progress.events.at(-1)?.id || old.current === null ||
    (current !== null && progress.queue.indexOf(current) <= progress.queue.indexOf(old.current)))) current = old.current;
  // A legacy snapshot has no completion flag. Once the notebook syncs it is no longer a disposable snapshot.
  const synced = revision === undefined || old?.finished !== undefined;
  const value = JSON.stringify({ ...report(lesson, { ...progress, current, events }), finished: synced ? finished : undefined });
  if (value === row.value) return 204;
  if (Buffer.byteLength(value) > MAX_PROGRESS_BYTES) return 413;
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

// A page always contains whole editions. The next selector starts at the first omitted one.
export function history(db: Db, owner: string, selector?: string) {
  let lesson = selector ?? null;
  let before = null;
  const continuation = /^_(all|lesson)-(\d{1,16})$/.exec(selector ?? '');
  if (continuation) {
    before = Number(continuation[2]);
    const start = db.prepare('SELECT lesson_id FROM shared_reports WHERE user_id = ? AND rowid = ?').get(owner, before);
    if (!start) return [];
    lesson = continuation[1] === 'lesson' ? String(start.lesson_id) : null;
  }
  const rows = db.prepare(`SELECT rowid, shared_at, value FROM shared_reports
    WHERE user_id = ? AND (? IS NULL OR lesson_id = ?) AND (? IS NULL OR rowid <= ?) ORDER BY rowid DESC`)
    .iterate(owner, lesson, lesson, before, before);
  const result: (History & { sharedAt: number; next?: string })[] = [];
  let bytes = 2;
  for (const row of rows) {
    bytes += Buffer.byteLength(String(row.value)) + 40;
    if (result.length && (bytes > MAX_PROGRESS_BYTES || result.length >= 100)) {
      result[result.length - 1].next = `_${lesson ? 'lesson' : 'all'}-${row.rowid}`;
      break;
    }
    result.push({ ...JSON.parse(String(row.value)), sharedAt: Number(row.shared_at) });
  }
  return result;
}
