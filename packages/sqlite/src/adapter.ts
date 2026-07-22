import { randomUUID } from 'node:crypto';
import type { AuthAdapter, RefreshSession, User } from '@aizvi/auth';
import type { SqlDriver } from './driver';
import { migrate } from './schema';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  is_verified: number;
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
    isVerified: row.is_verified === 1,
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

export type SqliteAuthAdapter = AuthAdapter & { close(): void };

/** Builds the AuthAdapter implementation on top of any SqlDriver-compatible database handle. */
export function createSqliteAuthAdapter(db: SqlDriver): SqliteAuthAdapter {
  migrate(db);

  const findUserByEmailStmt = db.prepare('SELECT * FROM users WHERE email = ?');
  const findUserByIdStmt = db.prepare('SELECT * FROM users WHERE id = ?');
  const insertUserStmt = db.prepare(`
    INSERT INTO users (id, email, password_hash, is_verified, verification_code, verification_expires, created_at, updated_at)
    VALUES (?, ?, ?, 0, ?, ?, ?, ?)
  `);
  const updateUserStmt = db.prepare(`
    UPDATE users SET
      email = ?, password_hash = ?, is_verified = ?, verification_code = ?, verification_expires = ?,
      reset_code = ?, reset_expires = ?, updated_at = ?
    WHERE id = ?
  `);
  const insertSessionStmt = db.prepare(`
    INSERT INTO mobile_auth_sessions (id, user_id, refresh_token_hash, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const findSessionStmt = db.prepare(
    'SELECT * FROM mobile_auth_sessions WHERE refresh_token_hash = ?'
  );
  const revokeSessionStmt = db.prepare(`
    UPDATE mobile_auth_sessions SET revoked_at = ?, updated_at = ?
    WHERE refresh_token_hash = ? AND revoked_at IS NULL
  `);

  return {
    async findUserByEmail(email) {
      const row = findUserByEmailStmt.get(email) as UserRow | null | undefined;
      return row ? toUser(row) : null;
    },

    async findUserById(id) {
      const row = findUserByIdStmt.get(id) as UserRow | null | undefined;
      return row ? toUser(row) : null;
    },

    async createUser(data) {
      const id = randomUUID();
      const now = new Date().toISOString();
      insertUserStmt.run(
        id,
        data.email,
        data.passwordHash,
        data.verificationCode,
        data.verificationExpiresAt,
        now,
        now
      );
      return toUser(findUserByIdStmt.get(id) as UserRow);
    },

    async updateUser(id, patch) {
      const current = findUserByIdStmt.get(id) as UserRow | null | undefined;
      if (!current) {
        return;
      }
      const merged = { ...toUser(current), ...patch };
      updateUserStmt.run(
        merged.email,
        merged.passwordHash,
        merged.isVerified ? 1 : 0,
        merged.verificationCode,
        merged.verificationExpiresAt,
        merged.resetCode,
        merged.resetExpiresAt,
        merged.updatedAt,
        id
      );
    },

    async createRefreshSession(data) {
      const now = new Date().toISOString();
      insertSessionStmt.run(randomUUID(), data.userId, data.tokenHash, data.expiresAt, now, now);
    },

    async findRefreshSession(tokenHash) {
      const row = findSessionStmt.get(tokenHash) as SessionRow | null | undefined;
      return row ? toSession(row) : null;
    },

    async revokeRefreshSession(tokenHash) {
      const now = new Date().toISOString();
      revokeSessionStmt.run(now, now, tokenHash);
    },

    close() {
      db.close();
    },
  };
}
