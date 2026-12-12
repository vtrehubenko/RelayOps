import type { ReactNode } from 'react';
import { requireUser } from '../../lib/server-session';
import { AppShell } from '../../components/app-shell';

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return <AppShell user={user}>{children}</AppShell>;
}
