/**
 * Minimal surface both `better-sqlite3` and `bun:sqlite` implement, used so
 * the adapter logic in adapter.ts is written once and shared by both drivers.
 */
export interface SqlStatement {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
}

export interface SqlDriver {
  exec(sql: string): unknown;
  prepare(sql: string): SqlStatement;
  close(): void;
}
