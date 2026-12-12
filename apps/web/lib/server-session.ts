import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { CurrentUser } from '@relayops/shared';

export async function requireUser(): Promise<CurrentUser> {
  const jar = await cookies();
  const response = await fetch(`${process.env.API_URL ?? 'http://127.0.0.1:3001'}/auth/me`, {
    headers: { Cookie: jar.toString() },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 401) redirect('/login');
  if (!response.ok) throw new Error('Unable to verify your session. Please try again.');
  return response.json() as Promise<CurrentUser>;
}
