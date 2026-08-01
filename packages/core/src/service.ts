import bcrypt from 'bcryptjs';
import {
  createRawRefreshToken,
  generateVerificationCode,
  hashRefreshToken,
  signMobileAccessToken,
  signSessionToken,
} from './session';
import type { AuthAdapter, EmailSender, PublicUser, User } from './types';

export class AuthError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

export interface AuthServiceConfig {
  adapter: AuthAdapter;
  mailer: EmailSender;
  jwtSecret: string;
  webTokenExpiresIn: string;
  accessTokenExpiresIn: string;
  refreshTokenDays: number;
  verificationCodeCooldownSeconds: number;
  verificationCodeExpiryMinutes: number;
  /**
   * Digits in a generated verification/reset code. Default: 6. Ignored if
   * `generateVerificationCode` is also set.
   */
  verificationCodeLength?: number;
  /**
   * Generates a verification/reset code. Defaults to a numeric CSPRNG code
   * `verificationCodeLength` digits long. Override this for a different length,
   * alphabet, or scheme entirely — the core never assumes a specific format when
   * comparing a submitted code, so any string generator/comparator pair works.
   */
  generateVerificationCode?: () => string;
}

function toPublicUser(user: User): PublicUser {
  return { id: user.id, email: user.email };
}

function codeExpiry(minutes: number): string {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

function normalizeEmail(email: string): string {
  return String(email ?? '')
    .trim()
    .toLowerCase();
}

function requireString(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new AuthError(message, 400);
  }
  return value;
}

export function createAuthService(config: AuthServiceConfig) {
  const {
    adapter,
    mailer,
    jwtSecret,
    webTokenExpiresIn,
    accessTokenExpiresIn,
    refreshTokenDays,
    verificationCodeCooldownSeconds,
    verificationCodeExpiryMinutes,
  } = config;
  const makeVerificationCode =
    config.generateVerificationCode ??
    (() => generateVerificationCode(config.verificationCodeLength));

  function assertVerificationCooldown(user: User): void {
    if (!user.updatedAt || verificationCodeCooldownSeconds <= 0) {
      return;
    }

    const updatedAt = new Date(user.updatedAt).getTime();
    if (Number.isNaN(updatedAt)) {
      return;
    }

    const remainingMs = verificationCodeCooldownSeconds * 1000 - (Date.now() - updatedAt);
    if (remainingMs > 0) {
      throw new AuthError(
        `Please wait ${Math.ceil(remainingMs / 1000)} seconds before requesting another verification code.`,
        429
      );
    }
  }

  async function signup(input: { email: string; password: string }) {
    const email = normalizeEmail(requireString(input.email, 'Email is required'));
    const password = requireString(input.password, 'Password is required');
    const existing = await adapter.findUserByEmail(email);

    if (existing) {
      if (!existing.isVerified) {
        assertVerificationCooldown(existing);
        const code = makeVerificationCode();
        await adapter.updateUser(existing.id, {
          verificationCode: code,
          verificationExpiresAt: codeExpiry(verificationCodeExpiryMinutes),
          updatedAt: new Date().toISOString(),
        });
        await mailer.sendVerificationEmail(email, code);
        return { message: 'A verification code has been sent to your email.', statusCode: 200 };
      }

      throw new AuthError('An account with this email already exists. Please log in.', 409);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const code = makeVerificationCode();
    await adapter.createUser({
      email,
      passwordHash,
      verificationCode: code,
      verificationExpiresAt: codeExpiry(verificationCodeExpiryMinutes),
    });
    await mailer.sendVerificationEmail(email, code);
    return { message: 'A verification code has been sent to your email.', statusCode: 201 };
  }

  async function verifyEmail(input: { email: string; code: string }) {
    const email = normalizeEmail(requireString(input.email, 'Email is required'));
    const code = requireString(input.code, 'Code is required');
    const user = await adapter.findUserByEmail(email);
    if (!user) {
      throw new AuthError('Invalid or expired verification code', 400);
    }

    if (user.isVerified) {
      return { message: 'Email already verified. Please log in.' };
    }

    if (
      user.verificationCode !== code ||
      !user.verificationExpiresAt ||
      new Date(user.verificationExpiresAt) < new Date()
    ) {
      throw new AuthError('Invalid or expired verification code', 400);
    }

    await adapter.updateUser(user.id, {
      isVerified: true,
      verificationCode: null,
      verificationExpiresAt: null,
      updatedAt: new Date().toISOString(),
    });

    const token = signSessionToken(user.id, jwtSecret, webTokenExpiresIn);
    return { token, user: toPublicUser(user), message: 'Email verified successfully' };
  }

  async function resendVerification(input: { email: string }) {
    const email = normalizeEmail(requireString(input.email, 'Email is required'));
    const user = await adapter.findUserByEmail(email);
    if (!user) {
      return { message: 'If an unverified account exists, a verification code has been sent.' };
    }
    if (user.isVerified) {
      throw new AuthError('Email already verified. Please log in.', 400);
    }

    assertVerificationCooldown(user);

    const code = makeVerificationCode();
    await adapter.updateUser(user.id, {
      verificationCode: code,
      verificationExpiresAt: codeExpiry(verificationCodeExpiryMinutes),
      updatedAt: new Date().toISOString(),
    });
    await mailer.sendVerificationEmail(email, code);
    return { message: 'Verification code resent' };
  }

  async function login(input: { email: string; password: string }) {
    const email = normalizeEmail(requireString(input.email, 'Email is required'));
    const password = requireString(input.password, 'Password is required');
    const user = await adapter.findUserByEmail(email);
    if (!user) {
      throw new AuthError('Invalid email or password', 401);
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
      throw new AuthError('Invalid email or password', 401);
    }

    if (!user.isVerified) {
      throw new AuthError('Please verify your email before logging in', 403, 'EMAIL_NOT_VERIFIED');
    }

    const token = signSessionToken(user.id, jwtSecret, webTokenExpiresIn);
    return { token, user: toPublicUser(user) };
  }

  async function createMobileSession(userId: string) {
    const refreshToken = createRawRefreshToken();
    await adapter.createRefreshSession({
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + refreshTokenDays * 24 * 60 * 60 * 1000).toISOString(),
    });

    return {
      accessToken: signMobileAccessToken(userId, jwtSecret, accessTokenExpiresIn),
      refreshToken,
    };
  }

  async function createMobileAuthPayload(userId: string) {
    const user = await adapter.findUserById(userId);
    if (!user || !user.isVerified) {
      throw new AuthError('Invalid or expired refresh token', 401);
    }

    return { user: toPublicUser(user), ...(await createMobileSession(user.id)) };
  }

  async function refresh(input: { refreshToken: string }) {
    const refreshToken = requireString(input.refreshToken, 'Refresh token is required');
    const tokenHash = hashRefreshToken(refreshToken);
    const session = await adapter.findRefreshSession(tokenHash);

    if (!session || session.revokedAt || new Date(session.expiresAt) < new Date()) {
      throw new AuthError('Invalid or expired refresh token', 401);
    }

    // Rotate refresh tokens so a captured old token cannot be reused.
    await adapter.revokeRefreshSession(tokenHash);
    return createMobileAuthPayload(session.userId);
  }

  async function logout(input: { refreshToken?: string }) {
    if (input.refreshToken) {
      await adapter.revokeRefreshSession(hashRefreshToken(input.refreshToken));
    }
  }

  async function forgotPassword(input: { email: string }) {
    const email = normalizeEmail(requireString(input.email, 'Email is required'));
    const user = await adapter.findUserByEmail(email);
    if (!user) {
      return { message: 'If that email exists, a reset code has been sent.' };
    }

    const code = makeVerificationCode();
    await adapter.updateUser(user.id, {
      resetCode: code,
      resetExpiresAt: codeExpiry(verificationCodeExpiryMinutes),
      updatedAt: new Date().toISOString(),
    });
    await mailer.sendPasswordResetEmail(email, code);
    return { message: 'If that email exists, a reset code has been sent.' };
  }

  async function resetPassword(input: { email: string; code: string; password: string }) {
    const email = normalizeEmail(requireString(input.email, 'Email is required'));
    const code = requireString(input.code, 'Code is required');
    const password = requireString(input.password, 'Password is required');
    const user = await adapter.findUserByEmail(email);

    if (
      !user ||
      user.resetCode !== code ||
      !user.resetExpiresAt ||
      new Date(user.resetExpiresAt) < new Date()
    ) {
      throw new AuthError('Invalid or expired reset code', 400);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await adapter.updateUser(user.id, {
      passwordHash,
      resetCode: null,
      resetExpiresAt: null,
      updatedAt: new Date().toISOString(),
    });
    return { message: 'Password reset successfully' };
  }

  async function getMe(userId: string) {
    const user = await adapter.findUserById(userId);
    if (!user) {
      throw new AuthError('User not found', 404);
    }
    return { user: toPublicUser(user) };
  }

  return {
    signup,
    verifyEmail,
    resendVerification,
    login,
    refresh,
    logout,
    forgotPassword,
    resetPassword,
    getMe,
    createMobileAuthPayload,
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
