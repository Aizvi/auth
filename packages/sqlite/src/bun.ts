import { Database } from 'bun:sqlite';
import { createSqliteAuthAdapter } from './adapter';
import type { SqliteAuthAdapter } from './adapter';

export { migrate } from './schema';
export { createSqliteAuthAdapter } from './adapter';
export type { SqliteAuthAdapter } from './adapter';
export type { SqlDriver, SqlStatement } from './driver';

export interface SqliteAdapterOptions {
  /** Path to the SQLite file. Created automatically if it doesn't exist. */
  file: string;
}

/** Bun build: backed by bun:sqlite. Resolved automatically when a consumer runs under Bun. */
export function sqliteAdapter(options: SqliteAdapterOptions): SqliteAuthAdapter {
  const db = new Database(options.file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  return createSqliteAuthAdapter(db);
}
