import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { clearAuthCookie, setAuthCookie } from './cookie';
import type { CookieConfig } from './cookie';
import { authMiddleware } from './middleware';
import type { AuthenticatedRequest } from './middleware';
import { AuthError, createAuthService } from './service';
import type { AuthAdapter, EmailSender } from './types';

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
}

function isMobileClient(req: Request): boolean {
  return String(req.get('X-Client-Type') || '').toLowerCase() === 'mobile';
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
  });

  const router = Router();

  async function sendAuthResult(
    req: Request,
    res: Response,
    message: string,
    result: { token?: string; user: { id: string; email: string } }
  ) {
    if (isMobileClient(req)) {
      const mobileAuth = await service.createMobileAuthPayload(result.user.id);
      res.json({ success: true, message, data: mobileAuth });
      return;
    }

    if (result.token) {
      setAuthCookie(res, result.token, cookieConfig);
    }
    res.json({ success: true, message, data: { user: result.user } });
  }

  router.post(
    '/signup',
    wrapAsync(async (req, res) => {
      const result = await service.signup(req.body ?? {});
      res.status(result.statusCode).json({ success: true, message: result.message });
    })
  );

  router.post(
    '/verify-email',
    wrapAsync(async (req, res) => {
      const result = await service.verifyEmail(req.body ?? {});
      if (!result.token || !result.user) {
        res.json({ success: true, message: result.message });
        return;
      }
      await sendAuthResult(req, res, result.message, result);
    })
  );

  router.post(
    '/resend-verification',
    wrapAsync(async (req, res) => {
      const result = await service.resendVerification(req.body ?? {});
      res.json({ success: true, message: result.message });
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
      res.json({ success: true, message: 'Session refreshed', data: result });
    })
  );

  router.post(
    '/forgot-password',
    wrapAsync(async (req, res) => {
      const result = await service.forgotPassword(req.body ?? {});
      res.json({ success: true, message: result.message });
    })
  );

  router.post(
    '/reset-password',
    wrapAsync(async (req, res) => {
      const result = await service.resetPassword(req.body ?? {});
      res.json({ success: true, message: result.message });
    })
  );

  router.get(
    '/me',
    authMiddleware(userConfig.jwtSecret, cookieConfig.name),
    wrapAsync(async (req, res) => {
      const userId = (req as AuthenticatedRequest).user?.id;
      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
      const result = await service.getMe(userId);
      res.json({ success: true, message: 'OK', data: result });
    })
  );

  router.post(
    '/logout',
    wrapAsync(async (req, res) => {
      await service.logout(req.body ?? {});
      clearAuthCookie(res, cookieConfig);
      res.json({ success: true, message: 'Signed out' });
    })
  );

  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof AuthError) {
      res.status(err.status).json({ success: false, message: err.message, code: err.code });
      return;
    }
    res.status(500).json({ success: false, message: 'Internal server error' });
  });

  return router;
}
