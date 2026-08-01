import { randomUUID } from 'node:crypto';
import type { AuthAdapter, RefreshSession, User } from '@aizvi/auth';
import type { PgDriver } from './driver';
import { migrate } from './schema';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  is_verified: boolean;
  verification_code: string | null;
  verification_expires: string | null;
  reset_code: string | null;
  reset_expires: string | null;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  refresh_token_hash: string;
  expires_at: string;
  revoked_at: string | null;
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    isVerified: row.is_verified,
    verificationCode: row.verification_code,
    verificationExpiresAt: row.verification_expires,
    resetCode: row.reset_code,
    resetExpiresAt: row.reset_expires,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toSession(row: SessionRow): RefreshSession {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.refresh_token_hash,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

/**
 * Builds the AuthAdapter implementation on top of any PgDriver-compatible
 * client. Runs the migration before returning, since Postgres has no
 * equivalent to better-sqlite3's synchronous open-and-go: every round trip,
 * including table creation, is a network call.
 *
 * Unlike `@aizvi/auth-sqlite`, this doesn't return a `close()` method: a
 * `PgDriver` here is just whatever you already connected with (a `Pool`, a
 * `Client`, a pglite instance, ...), and how you close it is up to you.
 * `postgresAdapter()` in index.ts, which opens its own `Pool`, adds `close()`
 * on top of this.
 */
export async function createPostgresAuthAdapter(db: PgDriver): Promise<AuthAdapter> {
  await migrate(db);

  const adapter: AuthAdapter = {
    async findUserByEmail(email) {
      const result = await db.query<UserRow>('SELECT * FROM users WHERE email = $1', [email]);
      const row = result.rows[0];
      return row ? toUser(row) : null;
    },

    async findUserById(id) {
      const result = await db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
      const row = result.rows[0];
      return row ? toUser(row) : null;
    },

    async createUser(data) {
      const id = randomUUID();
      const now = new Date().toISOString();
      const result = await db.query<UserRow>(
        `INSERT INTO users (id, email, password_hash, is_verified, verification_code, verification_expires, created_at, updated_at)
         VALUES ($1, $2, $3, false, $4, $5, $6, $6)
         RETURNING *`,
        [id, data.email, data.passwordHash, data.verificationCode, data.verificationExpiresAt, now]
      );
      return toUser(result.rows[0] as UserRow);
    },

    async updateUser(id, patch) {
      const current = await adapter.findUserById(id);
      if (!current) {
        return;
      }
      const merged = { ...current, ...patch };
      await db.query(
        `UPDATE users SET
           email = $1, password_hash = $2, is_verified = $3, verification_code = $4, verification_expires = $5,
           reset_code = $6, reset_expires = $7, updated_at = $8
         WHERE id = $9`,
        [
          merged.email,
          merged.passwordHash,
          merged.isVerified,
          merged.verificationCode,
          merged.verificationExpiresAt,
          merged.resetCode,
          merged.resetExpiresAt,
          merged.updatedAt,
          id,
        ]
      );
    },

    async createRefreshSession(data) {
      const now = new Date().toISOString();
      await db.query(
        `INSERT INTO mobile_auth_sessions (id, user_id, refresh_token_hash, expires_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [randomUUID(), data.userId, data.tokenHash, data.expiresAt, now]
      );
    },

    async findRefreshSession(tokenHash) {
      const result = await db.query<SessionRow>(
        'SELECT * FROM mobile_auth_sessions WHERE refresh_token_hash = $1',
        [tokenHash]
      );
      const row = result.rows[0];
      return row ? toSession(row) : null;
    },

    async revokeRefreshSession(tokenHash) {
      const now = new Date().toISOString();
      await db.query(
        `UPDATE mobile_auth_sessions SET revoked_at = $1, updated_at = $2
         WHERE refresh_token_hash = $3 AND revoked_at IS NULL`,
        [now, now, tokenHash]
      );
    },
  };

  return adapter;
}
