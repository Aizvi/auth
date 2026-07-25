import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createSqliteAuthAdapter } from '../src/node';
import type { SqliteAuthAdapter } from '../src/adapter';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Best effort: a leftover temp dir on a transient Windows file lock isn't a
// real failure. The OS temp folder is reaped independently of this suite.
async function removeDirWithRetry(dir: string, attempts = 3): Promise<void> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await sleep(30);
    }
  }
}

// createSqliteAuthAdapter() only requires exec/prepare/close — the same
// surface node:sqlite's built-in DatabaseSync already implements, so a
// consumer with an existing node:sqlite connection (e.g. one shared with
// other, non-auth tables) never needs better-sqlite3 or bun:sqlite at all.
describe('createSqliteAuthAdapter (node:sqlite)', () => {
  let dir: string;
  let db: DatabaseSync;
  let adapter: SqliteAuthAdapter;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aizvi-auth-sqlite-node-'));
    db = new DatabaseSync(join(dir, 'test.sqlite'));
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    adapter = createSqliteAuthAdapter(db);
  });

  afterEach(async () => {
    adapter.close();
    if (existsSync(dir)) {
      await removeDirWithRetry(dir);
    }
  });

  test('creates and finds a user by email and id', async () => {
    const user = await adapter.createUser({
      email: 'a@test.com',
      passwordHash: 'hash',
      verificationCode: '123456',
      verificationExpiresAt: new Date().toISOString(),
    });
    assert.equal(user.email, 'a@test.com');
    assert.equal(user.isVerified, false);

    const byEmail = await adapter.findUserByEmail('a@test.com');
    assert.equal(byEmail?.id, user.id);

    const byId = await adapter.findUserById(user.id);
    assert.equal(byId?.email, 'a@test.com');
  });

  test('updates a user and persists the change', async () => {
    const user = await adapter.createUser({
      email: 'b@test.com',
      passwordHash: 'hash',
      verificationCode: '123456',
      verificationExpiresAt: new Date().toISOString(),
    });

    await adapter.updateUser(user.id, { isVerified: true, verificationCode: null });

    const found = await adapter.findUserById(user.id);
    assert.equal(found?.isVerified, true);
    assert.equal(found?.verificationCode, null);
  });

  test('round-trips a refresh session: create, find, revoke', async () => {
    const user = await adapter.createUser({
      email: 'c@test.com',
      passwordHash: 'hash',
      verificationCode: '1',
      verificationExpiresAt: new Date().toISOString(),
    });
    await adapter.createRefreshSession({
      userId: user.id,
      tokenHash: 'tokenhash',
      expiresAt: new Date(Date.now() + 1_000_000).toISOString(),
    });

    const session = await adapter.findRefreshSession('tokenhash');
    assert.equal(session?.userId, user.id);
    assert.equal(session?.revokedAt, null);

    await adapter.revokeRefreshSession('tokenhash');
    const revoked = await adapter.findRefreshSession('tokenhash');
    assert.ok(revoked?.revokedAt);
  });

  test('works against a database that already has the auth tables (pre-existing schema)', async () => {
    // Mirrors a consumer with its own pre-existing users/mobile_auth_sessions
    // tables (e.g. created by its own migration) handing that same connection
    // to createSqliteAuthAdapter — migrate()'s CREATE TABLE IF NOT EXISTS must
    // be a no-op, not a conflict.
    const preDir = mkdtempSync(join(tmpdir(), 'aizvi-auth-sqlite-preexisting-'));
    const preDb = new DatabaseSync(join(preDir, 'test.sqlite'));
    preDb.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        is_verified INTEGER NOT NULL DEFAULT 0,
        verification_code TEXT,
        verification_expires TEXT,
        reset_code TEXT,
        reset_expires TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE mobile_auth_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        refresh_token_hash TEXT UNIQUE NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    const preAdapter = createSqliteAuthAdapter(preDb);
    const user = await preAdapter.createUser({
      email: 'preexisting@test.com',
      passwordHash: 'hash',
      verificationCode: '1',
      verificationExpiresAt: new Date().toISOString(),
    });
    assert.equal(user.email, 'preexisting@test.com');

    preAdapter.close();
    if (existsSync(preDir)) {
      await removeDirWithRetry(preDir);
    }
  });
});
