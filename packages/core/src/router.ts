import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { clearAuthCookie, getAuthCookie, setAuthCookie } from './cookie';
import type { CookieConfig } from './cookie';
import { AuthError, createAuthService } from './service';
import { verifyToken } from './session';
import type { AuthAdapter, EmailSender, PublicUser, User } from './types';

export interface AuthRouterConfig {
  adapter: AuthAdapter;
  mailer: EmailSender;
  jwtSecret: string;
  /** Name of the httpOnly cookie used for web sessions. Default: "auth_token". */
  cookieName?: string;
  /** Default: true in production, false otherwise. */
  cookieSecure?: boolean;
  cookieSameSite?: 'Lax' | 'Strict' | 'None';
  /** JWT lifetime for the web cookie session. Default: "7d". */
  webTokenExpiresIn?: string;
  /** JWT lifetime for the mobile access token. Default: "15m". */
  accessTokenExpiresIn?: string;
  /** Lifetime, in days, of the mobile refresh token. Default: 90. */
  refreshTokenDays?: number;
  /** Minimum seconds between verification/reset code sends. Default: 60. */
  verificationCodeCooldownSeconds?: number;
  /** Minutes before a verification/reset code expires. Default: 15. */
  verificationCodeExpiryMinutes?: number;
  /** Digits in a generated verification/reset code. Default: 6. Ignored if `generateVerificationCode` is set. */
  verificationCodeLength?: number;
  /** Fully custom verification/reset code generator, in place of the default numeric CSPRNG one. */
  generateVerificationCode?: () => string;
  /**
   * Shapes every JSON success body. Receives the HTTP status code, message, and
   * optional payload; returns whatever object should be sent as the response body.
   * Default: `{ success: true, message, data }`.
   */
  formatSuccessResponse?: (statusCode: number, message: string, data?: unknown) => unknown;
  /**
   * Shapes every JSON error body. Receives the HTTP status code, message, and the
   * optional `AuthError` code. Default: `{ success: false, message, code }`.
   */
  formatErrorResponse?: (statusCode: number, message: string, code?: string) => unknown;
  /** Overrides how the web session cookie is written. Default: a single httpOnly cookie. */
  setAuthCookie?: (res: Response, token: string, cookieConfig: CookieConfig) => void;
  /** Overrides how the web session cookie is cleared. Must pair with `setAuthCookie`. */
  clearAuthCookie?: (res: Response, cookieConfig: CookieConfig) => void;
  /** Shapes the `user` object returned by `GET /me`. Default: `{ id, email }`. */
  mapMeUser?: (user: User) => unknown;
  /**
   * Fires after a signup verification code is successfully confirmed (not on
   * later already-verified re-checks). Never awaited and never allowed to
   * reject into the response — failures are the hook's own responsibility.
   */
  onEmailVerified?: (user: PublicUser) => void | Promise<void>;
}

function isMobileClient(req: Request): boolean {
  return String(req.get('X-Client-Type') || '').toLowerCase() === 'mobile';
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice('Bearer '.length).trim();
}

function wrapAsync(handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

/**
 * Builds an Express router exposing /signup, /verify-email, /resend-verification,
 * /login, /refresh, /forgot-password, /reset-password, /me, and /logout.
 *
 * Web clients get an httpOnly session cookie. Clients sending
 * `X-Client-Type: mobile` get an access token + rotating refresh token pair
 * in the JSON response body instead.
 */
export function createAuthRouter(userConfig: AuthRouterConfig): Router {
  const cookieConfig: CookieConfig = {
    name: userConfig.cookieName ?? 'auth_token',
    maxAgeMs: 7 * 24 * 60 * 60 * 1000,
    secure: userConfig.cookieSecure ?? process.env.NODE_ENV === 'production',
    sameSite: userConfig.cookieSameSite ?? 'Lax',
  };

  const service = createAuthService({
    adapter: userConfig.adapter,
    mailer: userConfig.mailer,
    jwtSecret: userConfig.jwtSecret,
    webTokenExpiresIn: userConfig.webTokenExpiresIn ?? '7d',
    accessTokenExpiresIn: userConfig.accessTokenExpiresIn ?? '15m',
    refreshTokenDays: userConfig.refreshTokenDays ?? 90,
    verificationCodeCooldownSeconds: userConfig.verificationCodeCooldownSeconds ?? 60,
    verificationCodeExpiryMinutes: userConfig.verificationCodeExpiryMinutes ?? 15,
    verificationCodeLength: userConfig.verificationCodeLength,
    generateVerificationCode: userConfig.generateVerificationCode,
  });

  const router = Router();

  function respondSuccess(res: Response, statusCode: number, message: string, data?: unknown) {
    const body = userConfig.formatSuccessResponse
      ? userConfig.formatSuccessResponse(statusCode, message, data)
      : { success: true, message, data };
    res.status(statusCode).json(body);
  }

  function respondError(res: Response, statusCode: number, message: string, code?: string) {
    const body = userConfig.formatErrorResponse
      ? userConfig.formatErrorResponse(statusCode, message, code)
      : { success: false, message, code };
    res.status(statusCode).json(body);
  }

  function writeAuthCookie(res: Response, token: string) {
    if (userConfig.setAuthCookie) {
      userConfig.setAuthCookie(res, token, cookieConfig);
    } else {
      setAuthCookie(res, token, cookieConfig);
    }
  }

  function writeClearAuthCookie(res: Response) {
    if (userConfig.clearAuthCookie) {
      userConfig.clearAuthCookie(res, cookieConfig);
    } else {
      clearAuthCookie(res, cookieConfig);
    }
  }

  async function sendAuthResult(
    req: Request,
    res: Response,
    message: string,
    result: { token?: string; user: { id: string; email: string } }
  ) {
    if (isMobileClient(req)) {
      const mobileAuth = await service.createMobileAuthPayload(result.user.id);
      respondSuccess(res, 200, message, mobileAuth);
      return;
    }

    if (result.token) {
      writeAuthCookie(res, result.token);
    }
    respondSuccess(res, 200, message, { user: result.user });
  }

  router.post(
    '/signup',
    wrapAsync(async (req, res) => {
      const result = await service.signup(req.body ?? {});
      respondSuccess(res, result.statusCode, result.message);
    })
  );

  router.post(
    '/verify-email',
    wrapAsync(async (req, res) => {
      const result = await service.verifyEmail(req.body ?? {});
      if (!result.token || !result.user) {
        respondSuccess(res, 200, result.message);
        return;
      }
      if (userConfig.onEmailVerified) {
        const user = result.user;
        Promise.resolve()
          .then(() => userConfig.onEmailVerified!(user))
          .catch(() => {});
      }
      await sendAuthResult(req, res, result.message, result);
    })
  );

  router.post(
    '/resend-verification',
    wrapAsync(async (req, res) => {
      const result = await service.resendVerification(req.body ?? {});
      respondSuccess(res, 200, result.message);
    })
  );

  router.post(
    '/login',
    wrapAsync(async (req, res) => {
      const result = await service.login(req.body ?? {});
      await sendAuthResult(req, res, 'Signed in successfully', result);
    })
  );

  router.post(
    '/refresh',
    wrapAsync(async (req, res) => {
      const result = await service.refresh(req.body ?? {});
      respondSuccess(res, 200, 'Session refreshed', result);
    })
  );

  router.post(
    '/forgot-password',
    wrapAsync(async (req, res) => {
      const result = await service.forgotPassword(req.body ?? {});
      respondSuccess(res, 200, result.message);
    })
  );

  router.post(
    '/reset-password',
    wrapAsync(async (req, res) => {
      const result = await service.resetPassword(req.body ?? {});
      respondSuccess(res, 200, result.message);
    })
  );

  router.get(
    '/me',
    wrapAsync(async (req, res) => {
      // Inlined rather than delegating to the standalone authMiddleware()
      // helper, so a missing/invalid token still goes through
      // formatErrorResponse like every other error in this router.
      const token = getAuthCookie(req, cookieConfig.name) || getBearerToken(req);
      if (!token) {
        respondError(res, 401, 'Unauthorized');
        return;
      }
      const decoded = verifyToken(token, userConfig.jwtSecret);
      if (!decoded) {
        respondError(res, 401, 'Invalid or expired token');
        return;
      }

      const user = await userConfig.adapter.findUserById(decoded.id);
      if (!user) {
        throw new AuthError('User not found', 404);
      }
      const meUser = userConfig.mapMeUser
        ? userConfig.mapMeUser(user)
        : { id: user.id, email: user.email };
      respondSuccess(res, 200, 'OK', { user: meUser });
    })
  );

  router.post(
    '/logout',
    wrapAsync(async (req, res) => {
      await service.logout(req.body ?? {});
      writeClearAuthCookie(res);
      respondSuccess(res, 200, 'Signed out');
    })
  );

  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof AuthError) {
      respondError(res, err.status, err.message, err.code);
      return;
    }
    respondError(res, 500, 'Internal server error');
  });

  return router;
}
