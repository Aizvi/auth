export { createAuthRouter } from './router';
export type { AuthRouterConfig } from './router';

export { authMiddleware } from './middleware';
export type { AuthenticatedRequest } from './middleware';

export { AuthError, createAuthService } from './service';
export type { AuthService, AuthServiceConfig } from './service';

export { clearAuthCookie, getAuthCookie, setAuthCookie } from './cookie';
export type { CookieConfig } from './cookie';

export {
  createRawRefreshToken,
  generateVerificationCode,
  hashRefreshToken,
  signMobileAccessToken,
  signSessionToken,
  verifyToken,
} from './session';

export type {
  AuthAdapter,
  CreateRefreshSessionInput,
  CreateUserInput,
  EmailSender,
  PublicUser,
  RefreshSession,
  User,
} from './types';
