import { z } from 'zod';
import { ACTIVITIES, entrySeconds, type Entry } from '../shared/docket.ts';
import type { BackupPreview, Settings } from '../shared/settings.ts';
import { transaction, type Db } from './db.ts';
import { details, id, readEntries, seconds, time, writeEntries } from './docket.ts';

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
      }),
    )
    .min(1)
    .max(100)
    .refine((all) => new Set(all.map((language) => language.id)).size === all.length, 'Repeated language')
    .refine((all) => all.some((language) => language.active), 'Keep one language active'),
  theme: z.enum(['light', 'dark', 'auto']),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]),
}) satisfies z.ZodType<Settings>;

const current = z.object({
  format: z.literal('lingua-ledger'),
  version: z.literal(2),
  settings: settingsSchema,
  entries: z.array(
    details.extend({
      id,
      status: z.enum(['open', 'filed']),
      adjustSeconds: seconds,
      createdAt: time,
      filedAt: time.nullable(),
      intervals: z.array(
        z.strictObject({ id, startedAt: time, endedAt: time.nullable(), provisional: z.boolean() }).refine(
          (interval) => interval.endedAt === null || interval.endedAt >= interval.startedAt,
          'An interval ends before it starts',
        ),
      ),
    }),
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

const dayIn = (zone: string, value: string): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(value));
  } catch {
    throw new BackupError('Your time zone could not be read.');
  }
};

const fromFirstVersion = (file: z.infer<typeof first>, zone: string): Backup => {
  const media = new Map(file.media.map((item) => [item.id, item]));
  const link = (value: string | undefined): string => details.shape.link.safeParse(value ?? '').data ?? '';
  const base = { adjustSeconds: 0, intervals: [], removedAt: null } satisfies Partial<Entry>;
  const entries: Entry[] = file.activityLogs
    // An old file could hold other people's records. Only its owner's come across.
    .filter((log) => log.profileId === file.currentProfileId)
    .map((log) => {
      const at = Date.parse(log.occurredAt);
      const item = media.get(log.mediaId ?? '');
      return {
        ...base,
        id: log.id,
        activity: log.category,
        title: (log.action || item?.title || '').trim().slice(0, 200),
        note: (log.note ?? '').slice(0, 5000),
        link: link(item?.sourceUrl),
        languages: log.languageAllocations.map((share) => ({ id: share.languageId, weight: share.minutes })),
        day: dayIn(zone, log.occurredAt),
        status: 'filed',
        adjustSeconds: Math.round(log.durationMinutes * 60),
        createdAt: at,
        filedAt: at,
      };
    });
  const timer = file.activeTimer;
  if (timer && timer.accumulatedSeconds >= 1 && timer.languageIds.length > 0) {
    // Old files never said whether the clock was still running, so only counted time returns.
    entries.push({
      ...base,
      id: timer.id,
      activity: timer.category,
      title: timer.action.trim().slice(0, 200),
      note: '',
      link: '',
      languages: timer.languageIds.map((languageId) => ({ id: languageId, weight: 1 })),
      day: dayIn(zone, timer.startedAt),
      status: 'open',
      adjustSeconds: Math.round(timer.accumulatedSeconds),
      createdAt: Date.parse(timer.startedAt),
      filedAt: null,
    });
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
    const backup: Backup = old
      ? fromFirstVersion(first.parse(input), zone)
      : (({ settings, entries, archive }) => ({
          settings, archive, entries: entries.map((entry) => ({ ...entry, removedAt: null })),
        }))(current.parse(input));
    const known = new Set(backup.settings.languages.map((language) => language.id));
    if (backup.entries.some((entry) => entry.languages.some((share) => !known.has(share.id)))) {
      throw new BackupError('This file mentions a language it does not include.');
    }
    const intervals = backup.entries.flatMap((entry) => entry.intervals.map((interval) => interval.id));
    if (
      new Set(backup.entries.map((entry) => entry.id)).size !== backup.entries.length ||
      new Set(intervals).size !== intervals.length ||
      backup.entries.flatMap((entry) => entry.intervals).filter((interval) => interval.endedAt === null).length > 1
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
  return row ? { revision: row.revision, settings: JSON.parse(row.value) as Settings } : { revision: 0, settings: null };
};

export const exportBackup = (db: Db, userId: string) => {
  const row = db.prepare('SELECT archive FROM settings WHERE user_id = ?').get(userId) as
    | { archive: string | null }
    | undefined;
  return {
    format: 'lingua-ledger',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: readSettings(db, userId).settings,
    entries: readEntries(db, userId)
      .filter((entry) => entry.removedAt === null)
      .map(({ removedAt: _removed, ...entry }) => entry),
    archive: row?.archive ? (JSON.parse(row.archive) as Record<string, unknown>) : null,
  };
};

/** Replace everything this learner has, or nothing at all. */
export const restoreBackup = (db: Db, userId: string, { settings, entries, archive }: Backup): void =>
  transaction(db, () => {
    db.prepare('DELETE FROM entries WHERE user_id = ?').run(userId);
    writeEntries(db, userId, entries);
    db.prepare(
      `INSERT INTO settings (user_id, revision, value, archive) VALUES (?, 1, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1, value = excluded.value, archive = excluded.archive`,
    ).run(userId, JSON.stringify(settings), archive && JSON.stringify(archive));
    db.prepare('UPDATE users SET docket_version = docket_version + 1 WHERE id = ?').run(userId);
  });
