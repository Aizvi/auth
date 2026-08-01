import { Pool } from 'pg';
import type { PoolConfig } from 'pg';
import type { AuthAdapter } from '@aizvi/auth';
import { createPostgresAuthAdapter } from './adapter';

export { migrate } from './schema';
export { createPostgresAuthAdapter } from './adapter';
export type { PgDriver, PgQueryResult } from './driver';

export type PostgresAuthAdapter = AuthAdapter & { close(): Promise<void> };

export interface PostgresAdapterOptions extends Omit<PoolConfig, 'connectionString'> {
  /** Postgres connection string, e.g. `postgres://user:pass@host:5432/db`. */
  connectionString: string;
}

/** Opens its own `pg.Pool` and builds the AuthAdapter on top of it. */
export async function postgresAdapter(
  options: PostgresAdapterOptions
): Promise<PostgresAuthAdapter> {
  const pool = new Pool(options);
  const adapter = await createPostgresAuthAdapter(pool);
  return {
    ...adapter,
    async close() {
      await pool.end();
    },
  };
}
