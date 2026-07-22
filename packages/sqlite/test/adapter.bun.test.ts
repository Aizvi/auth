import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { sqliteAdapter } from '../src/bun';
import type { SqliteAuthAdapter } from '../src/adapter';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Best effort: on Windows, bun:sqlite doesn't always release its file handle
// immediately after close(), so a leftover temp dir here isn't a real failure.
// The OS temp folder is reaped independently of this suite.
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

describe('sqliteAdapter (bun, bun:sqlite)', () => {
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
    expect(user.email).toBe('a@test.com');
    expect(user.isVerified).toBe(false);

    const byEmail = await adapter.findUserByEmail('a@test.com');
    expect(byEmail?.id).toBe(user.id);

    const byId = await adapter.findUserById(user.id);
    expect(byId?.email).toBe('a@test.com');
  });

  test('returns null for an unknown user', async () => {
    expect(await adapter.findUserByEmail('nope@test.com')).toBeNull();
    expect(await adapter.findUserById('unknown-id')).toBeNull();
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
    expect(found?.isVerified).toBe(true);
    expect(found?.verificationCode).toBeNull();
  });

  test('rejects a duplicate email', async () => {
    await adapter.createUser({
      email: 'c@test.com',
      passwordHash: 'hash',
      verificationCode: '1',
      verificationExpiresAt: new Date().toISOString(),
    });
    await expect(
      adapter.createUser({
        email: 'c@test.com',
        passwordHash: 'hash2',
        verificationCode: '2',
        verificationExpiresAt: new Date().toISOString(),
      })
    ).rejects.toThrow();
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
    expect(session?.userId).toBe(user.id);
    expect(session?.revokedAt).toBeNull();

    await adapter.revokeRefreshSession('tokenhash');
    const revoked = await adapter.findRefreshSession('tokenhash');
    expect(revoked?.revokedAt).toBeTruthy();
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
    expect(found).not.toBeNull();
    second.close();
  });
});
