import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { AuthAdapter } from '@aizvi/auth';
import { createPostgresAuthAdapter } from '../src/adapter';

// PGlite is a real Postgres, compiled to WASM, that runs in-process with no
// server to start. It implements the same query(text, params) => { rows }
// shape as `pg`, so it exercises the exact SQL this adapter sends without
// needing a Postgres server for the test suite.
describe('createPostgresAuthAdapter (pglite)', () => {
  let db: PGlite;
  let adapter: AuthAdapter;

  beforeEach(async () => {
    db = new PGlite();
    adapter = await createPostgresAuthAdapter(db);
  });

  afterEach(async () => {
    await db.close();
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

  test('running migrate again is a no-op (idempotent CREATE TABLE IF NOT EXISTS)', async () => {
    await createPostgresAuthAdapter(db);
    const user = await adapter.createUser({
      email: 'e@test.com',
      passwordHash: 'hash',
      verificationCode: '1',
      verificationExpiresAt: new Date().toISOString(),
    });
    assert.equal(user.email, 'e@test.com');
  });
});
