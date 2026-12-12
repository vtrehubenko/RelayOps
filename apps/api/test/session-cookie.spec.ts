import { cookieName, cookieOptions } from '../src/auth/session-cookie';
describe('session cookie policy', () => {
  it('uses a secure host-only cookie in production', () => {
    expect(cookieName(true)).toBe('__Host-relayops-session');
    expect(cookieOptions(true)).toEqual({
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    });
  });
  it('allows local HTTP development without weakening HttpOnly', () => {
    expect(cookieOptions(false)).toMatchObject({ secure: false, httpOnly: true });
  });
});
