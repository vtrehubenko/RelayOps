import type { CookieOptions } from 'express';

export function cookieName(production: boolean): string {
  return production ? '__Host-relayops-session' : 'relayops_session';
}
export function cookieOptions(production: boolean): CookieOptions {
  return { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
}
