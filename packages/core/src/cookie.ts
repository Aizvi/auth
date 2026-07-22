import type { Request, Response } from 'express';

export interface CookieConfig {
  name: string;
  maxAgeMs: number;
  secure: boolean;
  sameSite: 'Lax' | 'Strict' | 'None';
}

interface SerializeOptions {
  maxAge?: number;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
}

function serializeCookie(name: string, value: string, options: SerializeOptions): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${Math.floor(options.maxAge / 1000)}`);
  }
  if (options.path) {
    parts.push(`Path=${options.path}`);
  }
  if (options.httpOnly) {
    parts.push('HttpOnly');
  }
  if (options.secure) {
    parts.push('Secure');
  }
  if (options.sameSite) {
    parts.push(`SameSite=${options.sameSite}`);
  }

  return parts.join('; ');
}

export function setAuthCookie(res: Response, token: string, config: CookieConfig): void {
  res.setHeader(
    'Set-Cookie',
    serializeCookie(config.name, token, {
      maxAge: config.maxAgeMs,
      path: '/',
      httpOnly: true,
      secure: config.secure,
      sameSite: config.sameSite,
    })
  );
}

export function clearAuthCookie(res: Response, config: CookieConfig): void {
  res.setHeader(
    'Set-Cookie',
    serializeCookie(config.name, '', {
      maxAge: 0,
      path: '/',
      httpOnly: true,
      secure: config.secure,
      sameSite: config.sameSite,
    })
  );
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) {
    return {};
  }

  return header.split(';').reduce<Record<string, string>>((cookies, part) => {
    const index = part.indexOf('=');
    if (index === -1) {
      return cookies;
    }

    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
    return cookies;
  }, {});
}

export function getAuthCookie(req: Request, name: string): string | undefined {
  return parseCookies(req)[name];
}
