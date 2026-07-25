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

describe('auth router with custom config hooks', () => {
  let server: Server;
  let baseUrl: string;
  let mailer: MemoryMailer;
  let verifiedUsers: string[];

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    mailer = createMemoryMailer();
    verifiedUsers = [];
    app.use(
      '/auth',
      createAuthRouter({
        adapter: createMemoryAdapter(),
        mailer,
        jwtSecret: 'test-secret',
        cookieName: 'custom_session',
        verificationCodeLength: 7,
        formatSuccessResponse: (statusCode, message, data) => ({
          status: statusCode,
          status_message: 'OK',
          message,
          ...(data !== undefined ? { data } : {}),
        }),
        formatErrorResponse: (statusCode, message, code) => ({
          status: statusCode,
          status_message: 'ERROR',
          message,
          ...(code ? { code } : {}),
        }),
        setAuthCookie: (res, token, cookieConfig) => {
          res.setHeader('Set-Cookie', [
            `${cookieConfig.name}=${token}; Path=/; HttpOnly`,
            'hint=1; Path=/',
          ]);
        },
        clearAuthCookie: (res, cookieConfig) => {
          res.setHeader('Set-Cookie', [
            `${cookieConfig.name}=; Path=/; Max-Age=0`,
            'hint=; Path=/; Max-Age=0',
          ]);
        },
        mapMeUser: (user) => ({ id: user.id, email: user.email, verified: user.isVerified }),
        onEmailVerified: (user) => {
          verifiedUsers.push(user.email);
        },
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

  test('formatSuccessResponse/formatErrorResponse reshape the envelope, verificationCodeLength changes the code length', async () => {
    const res = await fetch(`${baseUrl}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'hooked@test.com', password: 'password123' }),
    });
    const body = (await res.json()) as {
      status: number;
      status_message: string;
      success?: boolean;
    };
    expect(body.status).toBe(201);
    expect(body.status_message).toBe('OK');
    expect('success' in body).toBe(false);

    const code = mailer.sentVerification.find((entry) => entry.email === 'hooked@test.com')!.code;
    expect(code.length).toBe(7);

    const errRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nope@test.com', password: 'wrong' }),
    });
    const errBody = (await errRes.json()) as { status: number; status_message: string };
    expect(errRes.status).toBe(401);
    expect(errBody.status).toBe(401);
    expect(errBody.status_message).toBe('ERROR');
  });

  test('formatErrorResponse also applies to /me\'s own auth guard, not just the route handler', async () => {
    const noTokenRes = await fetch(`${baseUrl}/auth/me`);
    const noTokenBody = (await noTokenRes.json()) as { status: number; status_message: string };
    expect(noTokenRes.status).toBe(401);
    expect(noTokenBody.status).toBe(401);
    expect(noTokenBody.status_message).toBe('ERROR');
    expect('success' in noTokenBody).toBe(false);

    const badTokenRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: 'Bearer not-a-real-token' },
    });
    const badTokenBody = (await badTokenRes.json()) as { status: number; status_message: string };
    expect(badTokenRes.status).toBe(401);
    expect(badTokenBody.status).toBe(401);
  });

  test('setAuthCookie/clearAuthCookie overrides are used instead of the defaults', async () => {
    await fetch(`${baseUrl}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cookie@test.com', password: 'password123' }),
    });
    const code = mailer.sentVerification.find((entry) => entry.email === 'cookie@test.com')!.code;
    const verifyRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cookie@test.com', code }),
    });
    const cookie = verifyRes.headers.get('set-cookie');
    expect(cookie).toContain('custom_session=');
    expect(cookie).toContain('hint=1');

    const logoutRes = await fetch(`${baseUrl}/auth/logout`, { method: 'POST' });
    const clearedCookie = logoutRes.headers.get('set-cookie');
    expect(clearedCookie).toContain('custom_session=;');
    expect(clearedCookie).toContain('hint=;');
  });

  test('onEmailVerified fires after a successful verification', async () => {
    await fetch(`${baseUrl}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'notify@test.com', password: 'password123' }),
    });
    const code = mailer.sentVerification.find((entry) => entry.email === 'notify@test.com')!.code;
    await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'notify@test.com', code }),
    });
    // onEmailVerified is fire-and-forget; give the microtask queue a tick to run it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(verifiedUsers).toContain('notify@test.com');
  });

  test('mapMeUser shapes the /me response', async () => {
    await fetch(`${baseUrl}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
      body: JSON.stringify({ email: 'me@test.com', password: 'password123' }),
    });
    const code = mailer.sentVerification.find((entry) => entry.email === 'me@test.com')!.code;
    await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
      body: JSON.stringify({ email: 'me@test.com', code }),
    });
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
      body: JSON.stringify({ email: 'me@test.com', password: 'password123' }),
    });
    const loginBody = (await loginRes.json()) as { data: { accessToken: string } };

    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.data.accessToken}` },
    });
    const meBody = (await meRes.json()) as { data: { user: { verified: boolean } } };
    expect(meBody.data.user.verified).toBe(true);
  });
});
