import { describe, expect, test } from 'bun:test';
import { AuthError, createAuthService } from '../src';
import { createMemoryAdapter, createMemoryMailer } from './fixtures';

type ServiceOverrides = Partial<
  Omit<Parameters<typeof createAuthService>[0], 'adapter' | 'mailer'>
>;

function setup(overrides: ServiceOverrides = {}) {
  const adapter = createMemoryAdapter();
  const mailer = createMemoryMailer();
  const service = createAuthService({
    adapter,
    mailer,
    jwtSecret: 'test-secret',
    webTokenExpiresIn: '7d',
    accessTokenExpiresIn: '15m',
    refreshTokenDays: 90,
    // Disabled by default so tests can call signup/resend back to back;
    // the cooldown itself is covered by a dedicated test below.
    verificationCodeCooldownSeconds: 0,
    verificationCodeExpiryMinutes: 15,
    ...overrides,
  });
  return { adapter, mailer, service };
}

async function signUpAndVerify(
  service: ReturnType<typeof createAuthService>,
  mailer: ReturnType<typeof createMemoryMailer>,
  email = 'a@test.com',
  password = 'password123'
) {
  await service.signup({ email, password });
  const code = mailer.sentVerification[mailer.sentVerification.length - 1]!.code;
  return service.verifyEmail({ email, code });
}

describe('signup', () => {
  test('creates an unverified user and sends a verification email', async () => {
    const { service, mailer, adapter } = setup();
    const result = await service.signup({ email: 'a@test.com', password: 'password123' });
    expect(result.statusCode).toBe(201);
    expect(mailer.sentVerification.length).toBe(1);
    const user = await adapter.findUserByEmail('a@test.com');
    expect(user?.isVerified).toBe(false);
  });

  test('resends a code for an existing unverified user', async () => {
    const { service, mailer } = setup();
    await service.signup({ email: 'a@test.com', password: 'password123' });
    const result = await service.signup({ email: 'a@test.com', password: 'password123' });
    expect(result.statusCode).toBe(200);
    expect(mailer.sentVerification.length).toBe(2);
  });

  test('rejects signup for an already verified email', async () => {
    const { service, mailer } = setup();
    await signUpAndVerify(service, mailer);
    await expect(
      service.signup({ email: 'a@test.com', password: 'password123' })
    ).rejects.toBeInstanceOf(AuthError);
  });

  test('lowercases and trims the email', async () => {
    const { service, adapter } = setup();
    await service.signup({ email: '  A@Test.com  ', password: 'password123' });
    const user = await adapter.findUserByEmail('a@test.com');
    expect(user).not.toBeNull();
  });

  test('enforces a cooldown between verification code resends', async () => {
    const { service, mailer } = setup({ verificationCodeCooldownSeconds: 60 });
    await service.signup({ email: 'a@test.com', password: 'password123' });
    await expect(
      service.signup({ email: 'a@test.com', password: 'password123' })
    ).rejects.toBeInstanceOf(AuthError);
    expect(mailer.sentVerification.length).toBe(1);
  });

  test('verificationCodeLength changes the generated code length', async () => {
    const { service, mailer } = setup({ verificationCodeLength: 7 });
    await service.signup({ email: 'a@test.com', password: 'password123' });
    expect(mailer.sentVerification[0]!.code.length).toBe(7);
  });

  test('a custom generateVerificationCode overrides the built-in generator entirely', async () => {
    const { service, mailer } = setup({ generateVerificationCode: () => 'FIXED-CODE' });
    await service.signup({ email: 'a@test.com', password: 'password123' });
    expect(mailer.sentVerification[0]!.code).toBe('FIXED-CODE');
  });
});

describe('verifyEmail', () => {
  test('verifies with the correct code and issues a token', async () => {
    const { service, mailer } = setup();
    await service.signup({ email: 'a@test.com', password: 'password123' });
    const code = mailer.sentVerification[0]!.code;
    const result = await service.verifyEmail({ email: 'a@test.com', code });
    expect(result.token).toBeTruthy();
    expect(result.user?.email).toBe('a@test.com');
  });

  test('rejects an incorrect code', async () => {
    const { service } = setup();
    await service.signup({ email: 'a@test.com', password: 'password123' });
    await expect(
      service.verifyEmail({ email: 'a@test.com', code: 'wrong' })
    ).rejects.toBeInstanceOf(AuthError);
  });

  test('rejects an expired code', async () => {
    const { service, mailer, adapter } = setup();
    await service.signup({ email: 'a@test.com', password: 'password123' });
    const code = mailer.sentVerification[0]!.code;
    const user = await adapter.findUserByEmail('a@test.com');
    await adapter.updateUser(user!.id, {
      verificationExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    await expect(service.verifyEmail({ email: 'a@test.com', code })).rejects.toBeInstanceOf(
      AuthError
    );
  });
});

describe('login', () => {
  test('logs in with correct credentials', async () => {
    const { service, mailer } = setup();
    await signUpAndVerify(service, mailer);
    const result = await service.login({ email: 'a@test.com', password: 'password123' });
    expect(result.token).toBeTruthy();
  });

  test('rejects wrong password', async () => {
    const { service, mailer } = setup();
    await signUpAndVerify(service, mailer);
    await expect(
      service.login({ email: 'a@test.com', password: 'wrong-password' })
    ).rejects.toBeInstanceOf(AuthError);
  });

  test('rejects an unverified user', async () => {
    const { service } = setup();
    await service.signup({ email: 'a@test.com', password: 'password123' });
    await expect(
      service.login({ email: 'a@test.com', password: 'password123' })
    ).rejects.toBeInstanceOf(AuthError);
  });

  test('rejects an unknown email', async () => {
    const { service } = setup();
    await expect(
      service.login({ email: 'nope@test.com', password: 'password123' })
    ).rejects.toBeInstanceOf(AuthError);
  });
});

describe('refresh + logout', () => {
  test('rotates the refresh token on refresh and invalidates the old one', async () => {
    const { service, mailer } = setup();
    const { user } = await signUpAndVerify(service, mailer);
    const mobileAuth = await service.createMobileAuthPayload(user!.id);

    const refreshed = await service.refresh({ refreshToken: mobileAuth.refreshToken });
    expect(refreshed.refreshToken).not.toBe(mobileAuth.refreshToken);

    await expect(service.refresh({ refreshToken: mobileAuth.refreshToken })).rejects.toBeInstanceOf(
      AuthError
    );
  });

  test('rejects an unknown refresh token', async () => {
    const { service } = setup();
    await expect(service.refresh({ refreshToken: 'unknown' })).rejects.toBeInstanceOf(AuthError);
  });

  test('logout revokes the refresh token', async () => {
    const { service, mailer } = setup();
    const { user } = await signUpAndVerify(service, mailer);
    const mobileAuth = await service.createMobileAuthPayload(user!.id);

    await service.logout({ refreshToken: mobileAuth.refreshToken });

    await expect(service.refresh({ refreshToken: mobileAuth.refreshToken })).rejects.toBeInstanceOf(
      AuthError
    );
  });
});

describe('password reset', () => {
  test('resets the password with a valid code', async () => {
    const { service, mailer } = setup();
    await signUpAndVerify(service, mailer);
    await service.forgotPassword({ email: 'a@test.com' });
    const resetCode = mailer.sentReset[0]!.code;

    await service.resetPassword({ email: 'a@test.com', code: resetCode, password: 'newpass456' });

    const result = await service.login({ email: 'a@test.com', password: 'newpass456' });
    expect(result.token).toBeTruthy();
  });

  test('rejects an invalid reset code', async () => {
    const { service, mailer } = setup();
    await signUpAndVerify(service, mailer);
    await expect(
      service.resetPassword({ email: 'a@test.com', code: 'wrong', password: 'newpass456' })
    ).rejects.toBeInstanceOf(AuthError);
  });

  test('does not reveal whether an email exists', async () => {
    const { service } = setup();
    const result = await service.forgotPassword({ email: 'nope@test.com' });
    expect(result.message).toBe('If that email exists, a reset code has been sent.');
  });
});

describe('getMe', () => {
  test('returns the public user for a known id', async () => {
    const { service, mailer } = setup();
    const { user } = await signUpAndVerify(service, mailer);
    const result = await service.getMe(user!.id);
    expect(result.user.email).toBe('a@test.com');
  });

  test('rejects an unknown id', async () => {
    const { service } = setup();
    await expect(service.getMe('unknown-id')).rejects.toBeInstanceOf(AuthError);
  });
});
