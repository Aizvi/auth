import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createAuthRouter } from '../src';
import { createMemoryAdapter, createMemoryMailer } from './fixtures';
import type { MemoryMailer } from './fixtures';

describe('auth router', () => {
  let server: Server;
  let baseUrl: string;
  let mailer: MemoryMailer;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    mailer = createMemoryMailer();
    app.use(
      '/auth',
      createAuthRouter({
        adapter: createMemoryAdapter(),
        mailer,
        jwtSecret: 'test-secret',
      })
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(() => {
    server.close();
  });

  async function signupAndVerify(email: string, extraHeaders: Record<string, string> = {}) {
    await fetch(`${baseUrl}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123' }),
    });
    const code = mailer.sentVerification.filter((entry) => entry.email === email).pop()!.code;
    return fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify({ email, code }),
    });
  }

  test('web login sets an httpOnly session cookie', async () => {
    await signupAndVerify('web@test.com');

    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'web@test.com', password: 'password123' }),
    });
    const body = (await res.json()) as { success: boolean };
    expect(body.success).toBe(true);
    const cookie = res.headers.get('set-cookie');
    expect(cookie).toContain('auth_token=');
    expect(cookie).toContain('HttpOnly');
  });

  test('mobile login returns an access + refresh token pair instead of a cookie', async () => {
    await signupAndVerify('mobile@test.com', { 'X-Client-Type': 'mobile' });

    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
      body: JSON.stringify({ email: 'mobile@test.com', password: 'password123' }),
    });
    const body = (await res.json()) as { data: { accessToken: string; refreshToken: string } };
    expect(body.data.accessToken).toBeTruthy();
    expect(body.data.refreshToken).toBeTruthy();
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  test('rejects invalid login credentials', async () => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nope@test.com', password: 'wrong' }),
    });
    expect(res.status).toBe(401);
  });

  test('/me requires authentication', async () => {
    const res = await fetch(`${baseUrl}/auth/me`);
    expect(res.status).toBe(401);
  });

  test('/me returns the current user for a valid bearer token', async () => {
    await signupAndVerify('bearer@test.com', { 'X-Client-Type': 'mobile' });
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
      body: JSON.stringify({ email: 'bearer@test.com', password: 'password123' }),
    });
    const loginBody = (await loginRes.json()) as { data: { accessToken: string } };

    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.data.accessToken}` },
    });
    const meBody = (await meRes.json()) as { data: { user: { email: string } } };
    expect(meBody.data.user.email).toBe('bearer@test.com');
  });

  test('logout clears the session cookie', async () => {
    const res = await fetch(`${baseUrl}/auth/logout`, { method: 'POST' });
    const cookie = res.headers.get('set-cookie');
    expect(cookie).toContain('auth_token=;');
  });
});
