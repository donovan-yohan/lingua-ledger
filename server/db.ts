import { mkdirSync } from 'node:fs';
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

  CREATE TABLE ledgers (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state)),
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE entries (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    activity TEXT NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL,
    media_id TEXT,
    languages TEXT NOT NULL CHECK (json_valid(languages)),
    day TEXT NOT NULL,
    adjust_seconds INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    filed_at INTEGER,
    removed_at INTEGER,
    PRIMARY KEY (user_id, id)
  ) STRICT;

  CREATE TABLE intervals (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER CHECK (ended_at IS NULL OR ended_at >= started_at),
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id, entry_id) REFERENCES entries(user_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX intervals_entry ON intervals(user_id, entry_id);
  CREATE INDEX intervals_time ON intervals(user_id, started_at);
  -- One running clock per learner, enforced here rather than hoped for in the UI.
  CREATE UNIQUE INDEX one_running_clock ON intervals(user_id) WHERE ended_at IS NULL;

  CREATE TABLE images (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    bytes BLOB NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX images_user ON images(user_id);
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
