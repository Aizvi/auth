import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { sqliteAdapter } from '../src/node';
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

describe('sqliteAdapter (node, better-sqlite3)', () => {
  let dir: string;
  let adapter: SqliteAuthAdapter;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aizvi-auth-sqlite-'));
    adapter = sqliteAdapter({ file: join(dir, 'test.sqlite') });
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

  test('returns null for an unknown user', async () => {
    assert.equal(await adapter.findUserByEmail('nope@test.com'), null);
    assert.equal(await adapter.findUserById('unknown-id'), null);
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

  test('rejects a duplicate email', async () => {
    await adapter.createUser({
      email: 'c@test.com',
      passwordHash: 'hash',
      verificationCode: '1',
      verificationExpiresAt: new Date().toISOString(),
    });
    await assert.rejects(
      adapter.createUser({
        email: 'c@test.com',
        passwordHash: 'hash2',
        verificationCode: '2',
        verificationExpiresAt: new Date().toISOString(),
      })
    );
  });

  test('round-trips a refresh session: create, find, revoke', async () => {
    const user = await adapter.createUser({
      email: 'd@test.com',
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

  test('data survives reopening the same file', async () => {
    const filePath = join(dir, 'persist.sqlite');
    const first = sqliteAdapter({ file: filePath });
    await first.createUser({
      email: 'e@test.com',
      passwordHash: 'hash',
      verificationCode: '1',
      verificationExpiresAt: new Date().toISOString(),
    });
    first.close();

    const second = sqliteAdapter({ file: filePath });
    const found = await second.findUserByEmail('e@test.com');
    assert.notEqual(found, null);
    second.close();
  });
});
