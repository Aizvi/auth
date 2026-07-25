import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

export interface DecodedToken {
  id: string;
}

export function signSessionToken(userId: string, secret: string, expiresIn: string): string {
  return jwt.sign({ id: userId }, secret, { expiresIn } as jwt.SignOptions);
}

export function signMobileAccessToken(userId: string, secret: string, expiresIn: string): string {
  return jwt.sign({ id: userId, type: 'mobile_access' }, secret, {
    expiresIn,
  } as jwt.SignOptions);
}

export function verifyToken(token: string, secret: string): DecodedToken | null {
  try {
    const decoded = jwt.verify(token, secret);
    if (typeof decoded === 'object' && decoded !== null && 'id' in decoded) {
      return { id: String((decoded as { id: unknown }).id) };
    }
    return null;
  } catch {
    return null;
  }
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createRawRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function generateVerificationCode(length = 6): string {
  const min = 10 ** (length - 1);
  const max = 10 ** length;
  return crypto.randomInt(min, max).toString();
}
