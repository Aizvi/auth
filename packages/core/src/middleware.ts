import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getAuthCookie } from './cookie';
import { verifyToken } from './session';

export interface AuthenticatedRequest extends Request {
  user?: { id: string };
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice('Bearer '.length).trim();
}

/**
 * Express middleware that authenticates a request via either the web session
 * cookie or an `Authorization: Bearer` token (mobile), and sets `req.user`.
 */
export function authMiddleware(jwtSecret: string, cookieName: string): RequestHandler {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = getAuthCookie(req, cookieName) || getBearerToken(req);
    if (!token) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const decoded = verifyToken(token, jwtSecret);
    if (!decoded) {
      res.status(401).json({ success: false, message: 'Invalid or expired token' });
      return;
    }

    req.user = { id: decoded.id };
    next();
  };
}
