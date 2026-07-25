import Database from 'better-sqlite3';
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

/** Node.js build: backed by better-sqlite3. Resolved for any consumer not running under Bun. */
export function sqliteAdapter(options: SqliteAdapterOptions): SqliteAuthAdapter {
  const db = new Database(options.file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return createSqliteAuthAdapter(db);
}
