import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Append only. Each string runs once, in order, tracked by PRAGMA user_version. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar_url TEXT,
    docket_version INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    value TEXT NOT NULL CHECK (json_valid(value)),
    -- Data from the first version of the app that has no screen now. Kept for backups.
    archive TEXT CHECK (archive IS NULL OR json_valid(archive))
  ) STRICT;

  CREATE TABLE entries (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    activity TEXT NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL,
    link TEXT NOT NULL,
    languages TEXT NOT NULL CHECK (json_valid(languages)),
    day TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    filed_at INTEGER,
    removed_at INTEGER,
    correction TEXT CHECK (correction IS NULL OR json_valid(correction)),
    halts TEXT NOT NULL CHECK (json_valid(halts)),
    chosen_at TEXT NOT NULL CHECK (json_valid(chosen_at)),
    PRIMARY KEY (user_id, id)
  ) STRICT;

  -- What the learner pressed. Counted time is worked out from these by settle in shared/docket.ts.
  CREATE TABLE taps (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    stopped_at INTEGER,
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id, entry_id) REFERENCES entries(user_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX taps_entry ON taps(user_id, entry_id);
  `,
  `ALTER TABLE entries ADD COLUMN focuses TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(focuses));`,
  `
  ALTER TABLE entries RENAME COLUMN focuses TO tags;
  UPDATE entries SET chosen_at = json_remove(json_set(chosen_at, '$.tags', json_extract(chosen_at, '$.focuses')), '$.focuses')
    WHERE json_type(chosen_at, '$.focuses') IS NOT NULL;
  `,
  `
  CREATE TABLE IF NOT EXISTS teaching_keys (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires INTEGER NOT NULL,
    goals INTEGER NOT NULL,
    reports INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS lessons (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    draft TEXT CHECK (draft IS NULL OR json_valid(draft)),
    preview_id TEXT,
    published INTEGER,
    visible INTEGER NOT NULL DEFAULT 0,
    start_day TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, id)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS editions (
    user_id TEXT NOT NULL,
    lesson_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    content TEXT NOT NULL CHECK (json_valid(content)),
    PRIMARY KEY (user_id, lesson_id, version),
    FOREIGN KEY (user_id, lesson_id) REFERENCES lessons(user_id, id) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE IF NOT EXISTS shared_reports (
    user_id TEXT NOT NULL,
    lesson_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    shared_at INTEGER NOT NULL,
    value TEXT NOT NULL CHECK (json_valid(value)),
    PRIMARY KEY (user_id, lesson_id, version),
    FOREIGN KEY (user_id, lesson_id, version) REFERENCES editions(user_id, lesson_id, version) ON DELETE CASCADE
  ) STRICT;
  `,
  `ALTER TABLE editions ADD COLUMN report_revision INTEGER NOT NULL DEFAULT 0;`,
  `
  ALTER TABLE teaching_keys ADD COLUMN approval_required INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE lessons ADD COLUMN approved_revision INTEGER;
  `,
];

export type Db = DatabaseSync;

export const openDatabase = (path: string): Db => {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > MIGRATIONS.length) {
    throw new Error(`Database version ${current} is newer than this server supports.`);
  }
  // An upgrade cannot be undone, so keep the database as it was, beside the new one.
  const copy = `${path}.v${current}`;
  if (current > 0 && current < MIGRATIONS.length && path !== ':memory:' && !existsSync(copy)) {
    db.prepare('VACUUM INTO ?').run(copy);
    console.log(`Kept the database as it was at ${copy}`);
  }
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
  return db;
};

export const transaction = <Result>(db: Db, run: () => Result): Result => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
};
