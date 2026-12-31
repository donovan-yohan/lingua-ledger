import { z } from 'zod';
import {
  ACTIVITIES, chosenNow, DAY_STARTS_AT_HOUR, entrySeconds, newEntry, renameFocuses, settle, shiftDay, stopped, type Entry,
} from '../shared/docket.ts';
import { isKind, type Goal } from '../shared/goals.ts';
import { recommendedTags, upToDate, type BackupPreview, type Settings } from '../shared/settings.ts';
import { transaction, type Db } from './db.ts';
import { day, details, id, readEntries, seconds, tapIds, time, writeEntries } from './docket.ts';

export const goal = z.strictObject({
  id,
  minutes: z.number().int().min(1).max(600_000),
  every: z.enum(['day', 'week', 'month', 'dates']),
  from: day.optional(),
  to: day.optional(),
  language: id,
  kind: z.string().max(90).refine(isKind, 'Not a kind of practice'),
}).refine(
  ({ every, from, to }) => (every === 'dates' ? from !== undefined && to !== undefined && from <= to : from === undefined && to === undefined),
  'Dates that do not fit the goal',
) satisfies z.ZodType<Goal>;

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const settingsSchema = z.strictObject({
  languages: z
    .array(
      z.strictObject({
        id,
        name: z.string().trim().min(1).max(60),
        nativeName: z.string().max(60),
        color,
        active: z.boolean(),
        classroomTag: id.optional(),
        // Missing from older backups, and from pages opened before tags existed.
        tags: z
          .array(z.strictObject({ id, name: z.string().trim().min(1).max(40), removed: z.boolean().optional() }))
          .max(200)
          .refine((all) => new Set(all.map((tag) => tag.id)).size === all.length, 'Repeated tag')
          .optional(),
      }).transform((language) => ({ ...language, tags: language.tags ?? recommendedTags(language.id) })),
    )
    .min(1)
    .max(100)
    .refine((all) => new Set(all.map((language) => language.id)).size === all.length, 'Repeated language')
    .refine((all) => all.some((language) => language.active), 'Keep one language active'),
  theme: z.enum(['light', 'dark', 'auto']),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]),
  // Both are missing from older backups. The settings route also has to allow for pages opened before goals existed.
  goals: z.array(goal).max(100).refine((all) => new Set(all.map((one) => one.id)).size === all.length, 'Repeated goal').default([]),
  pinnedGoal: id.nullable().default(null),
}) satisfies z.ZodType<Settings>;

const current = z.object({
  format: z.literal('lingua-ledger'),
  version: z.literal(2),
  settings: settingsSchema,
  entries: z.array(
    z.preprocess(renameFocuses, details.extend({
      id,
      createdAt: time,
      filedAt: time.nullable(),
      correction: z.strictObject({ seconds, at: time, taps: tapIds }).nullable(),
      taps: z.array(
        z.strictObject({ id, startedAt: time, stoppedAt: time }).refine(
          (tap) => tap.stoppedAt >= tap.startedAt, 'A clock stops before it starts',
        ),
      ),
    })),
  ),
  archive: z.record(z.string(), z.unknown()).nullable(),
});

const dateTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Not a date');
/** The part of a first-version export that still has a home. Everything else is archived whole. */
const first = z.looseObject({
  schemaVersion: z.literal(1),
  currentProfileId: z.string(),
  languages: z.array(
    z.looseObject({ id, name: z.string(), nativeName: z.string(), color: z.string(), active: z.boolean() }),
  ),
  activityLogs: z.array(
    z.looseObject({
      id,
      profileId: z.string(),
      action: z.string(),
      category: z.enum(ACTIVITIES),
      durationMinutes: z.number().positive(),
      languageAllocations: z.array(z.object({ languageId: id, minutes: z.number().positive() })).min(1),
      occurredAt: dateTime,
      mediaId: z.string().optional(),
      note: z.string().optional(),
    }),
  ),
  media: z.array(z.looseObject({ id: z.string(), title: z.string(), sourceUrl: z.string().optional() })),
  preferences: z.looseObject({ theme: z.enum(['light', 'dark', 'system']), weekStartsOn: settingsSchema.shape.weekStartsOn }),
  activeTimer: z
    .looseObject({
      id,
      startedAt: dateTime,
      accumulatedSeconds: z.number().min(0),
      languageIds: z.array(id),
      category: z.enum(ACTIVITIES),
      action: z.string(),
    })
    .optional(),
});

export interface Backup {
  settings: Settings;
  entries: Entry[];
  archive: Record<string, unknown> | null;
}

/** A file problem worth showing to the person who chose it. */
export class BackupError extends Error {}

/** The study day in the learner's zone. The server's own zone never matters. */
const dayIn = (zone: string, value: string): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    }).formatToParts(new Date(value));
    const part = (type: string): string => parts.find((candidate) => candidate.type === type)!.value;
    const date = `${part('year')}-${part('month')}-${part('day')}`;
    return Number(part('hour')) < DAY_STARTS_AT_HOUR ? shiftDay(date, -1) : date;
  } catch {
    throw new BackupError('Your time zone could not be read.');
  }
};

const fromFirstVersion = (file: z.infer<typeof first>, zone: string): Backup => {
  const media = new Map(file.media.map((item) => [item.id, item]));
  const link = (value: string | undefined): string => details.shape.link.safeParse(value ?? '').data ?? '';
  const entries: Entry[] = file.activityLogs
    // An old file could hold other people's records. Only its owner's come across.
    .filter((log) => log.profileId === file.currentProfileId)
    .map((log) => {
      const at = Date.parse(log.occurredAt);
      const item = media.get(log.mediaId ?? '');
      return newEntry(log.id, {
        activity: log.category,
        tags: [],
        title: (log.action || item?.title || '').trim().slice(0, 200),
        note: (log.note ?? '').slice(0, 5000),
        link: link(item?.sourceUrl),
        languages: log.languageAllocations.map((share) => ({ id: share.languageId, weight: share.minutes })),
        day: dayIn(zone, log.occurredAt),
      }, at, { filedAt: at, correction: { seconds: Math.round(log.durationMinutes * 60), at, taps: [] } });
    });
  const timer = file.activeTimer;
  if (timer && timer.accumulatedSeconds >= 1 && timer.languageIds.length > 0) {
    // Old files never said whether the clock was still running, so only counted time returns.
    const at = Date.parse(timer.startedAt);
    entries.push(newEntry(timer.id, {
      activity: timer.category,
      tags: [],
      title: timer.action.trim().slice(0, 200),
      note: '',
      link: '',
      languages: timer.languageIds.map((languageId) => ({ id: languageId, weight: 1 })),
      day: dayIn(zone, timer.startedAt),
    }, at, { correction: { seconds: Math.round(timer.accumulatedSeconds), at, taps: [] } }));
  }
  const { activityLogs: _logs, activeTimer: _timer, ...archive } = file;
  return {
    entries,
    archive,
    settings: settingsSchema.parse({
      languages: file.languages.map(({ id: languageId, name, nativeName, color: tint, active }) => ({
        id: languageId, name, nativeName, active, color: color.safeParse(tint).data ?? '#5b8a72',
      })),
      theme: file.preferences.theme === 'system' ? 'auto' : file.preferences.theme,
      weekStartsOn: file.preferences.weekStartsOn,
    }),
  };
};

export const readBackup = (input: unknown, zone: string): Backup => {
  try {
    const old = (input as { schemaVersion?: unknown } | null)?.schemaVersion === 1;
    const read = (): Backup => {
      const { settings, archive, entries } = current.parse(input);
      return {
        settings, archive,
        entries: entries.map(({ id: entryId, createdAt, filedAt, correction, taps, ...rest }) =>
          newEntry(entryId, rest, createdAt, { filedAt, correction, taps })),
      };
    };
    const file = old ? fromFirstVersion(first.parse(input), zone) : read();
    const backup: Backup = { ...file, entries: settle(file.entries) };
    const known = new Set(backup.settings.languages.map((language) => language.id));
    if (backup.entries.some((entry) => entry.languages.some((share) => !known.has(share.id)))) {
      throw new BackupError('This file mentions a language it does not include.');
    }
    const taps = backup.entries.flatMap((entry) => entry.taps.map((tap) => tap.id));
    if (
      new Set(backup.entries.map((entry) => entry.id)).size !== backup.entries.length ||
      new Set(taps).size !== taps.length
    ) {
      throw new BackupError('This file has repeated entries.');
    }
    return backup;
  } catch (error) {
    if (error instanceof z.ZodError) throw new BackupError('This is not a Lingua Ledger backup, or it is damaged.');
    throw error;
  }
};

export const previewBackup = ({ entries, settings, archive }: Backup, now = Date.now()): BackupPreview => {
  const days = entries.map((entry) => entry.day).sort();
  return {
    entries: entries.length,
    drafts: entries.filter((entry) => entry.status === 'open').length,
    minutes: Math.round(entries.reduce((sum, entry) => sum + entrySeconds(entry, now), 0) / 60),
    languages: settings.languages.map((language) => language.name),
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    archived: ['media', 'journals', 'goals', 'collections'].filter(
      (key) => Array.isArray(archive?.[key]) && archive[key].length > 0,
    ),
  };
};

export const readSettings = (db: Db, userId: string): { revision: number; settings: Settings | null } => {
  const row = db.prepare('SELECT revision, value FROM settings WHERE user_id = ?').get(userId) as
    | { revision: number; value: string }
    | undefined;
  return row ? { revision: row.revision, settings: upToDate(JSON.parse(row.value) as Settings) } : { revision: 0, settings: null };
};

/** A stale tab or a teaching agent cannot erase a newer save. */
export const writeSettings = (db: Db, id: string, revision: number, settings: Settings) => db.prepare(
  `INSERT INTO settings (user_id, revision, value) SELECT ?, 1, ?
   WHERE ? = 0 OR EXISTS (SELECT 1 FROM settings WHERE user_id = ?)
   ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1, value = excluded.value
   WHERE settings.revision = ? RETURNING revision`,
).get(id, JSON.stringify(settings), revision, id, revision) as { revision: number } | undefined;

/** A finished copy. A clock still running is stopped in the file, or it would keep counting there. */
export const exportBackup = (db: Db, userId: string, now = Date.now()) => {
  const row = db.prepare('SELECT archive FROM settings WHERE user_id = ?').get(userId) as
    | { archive: string | null }
    | undefined;
  return {
    format: 'lingua-ledger',
    version: 2,
    exportedAt: new Date(now).toISOString(),
    settings: readSettings(db, userId).settings,
    entries: stopped(readEntries(db, userId), now)
      .filter((entry) => entry.status !== 'removed')
      .map(({ removedAt: _removed, chosenAt: _chosen, halts: _halts, status: _status, intervals: _intervals, ...entry }) => entry),
    archive: row?.archive ? (JSON.parse(row.archive) as Record<string, unknown>) : null,
  };
};

/** Replace everything this learner has, or nothing at all. */
export const restoreBackup = (db: Db, userId: string, { settings, entries, archive }: Backup, now = Date.now()): void =>
  transaction(db, () => {
    db.prepare('DELETE FROM entries WHERE user_id = ?').run(userId);
    writeEntries(db, userId, chosenNow(entries, now));
    db.prepare(
      `INSERT INTO settings (user_id, revision, value, archive) VALUES (?, 1, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1, value = excluded.value, archive = excluded.archive`,
    ).run(userId, JSON.stringify(settings), archive && JSON.stringify(archive));
    db.prepare('UPDATE users SET docket_version = docket_version + 1 WHERE id = ?').run(userId);
  });
