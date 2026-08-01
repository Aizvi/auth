/**
 * Minimal surface any Postgres client needs to implement, used so the
 * adapter logic in adapter.ts works with `pg`'s Pool and Client,
 * `@electric-sql/pglite`, or any other driver whose `query()` shape matches,
 * without wrapping any of them first.
 */
export interface PgQueryResult<T> {
  rows: T[];
}

export interface PgDriver {
  query<T = unknown>(text: string, params?: unknown[]): Promise<PgQueryResult<T>>;
}
