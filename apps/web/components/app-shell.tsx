'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CurrentUser, WorkspaceSummary } from '@relayops/shared';
import { api } from '../lib/api';
import { Brand, Icon } from './identity';
import { ThemeToggle } from './theme-toggle';
import { LiveMonitor } from './live-monitor';

const navigation = [
  ['/dashboard', 'grid', 'Overview'],
  ['/analytics', 'chart', 'Analytics'],
  ['/endpoints', 'route', 'Endpoints'],
  ['/destinations', 'send', 'Destinations'],
  ['/events', 'inbox', 'Events'],
  ['/deliveries', 'pulse', 'Deliveries'],
  ['/failures', 'alert', 'Failed deliveries'],
  ['/integrations', 'code', 'Integrations'],
  ['/workspaces', 'layers', 'Workspaces'],
  ['/settings', 'settings', 'Settings'],
] as const;

interface WorkspaceContextValue {
  user: CurrentUser;
  workspaces: WorkspaceSummary[];
  active?: WorkspaceSummary;
  select: (id: string) => void;
}
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('Workspace provider is missing');
  return context;
}

export function AppShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const client = useQueryClient();
  const [selectedId, select] = useState<string>();
  const [open, setOpen] = useState(false);
  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api<WorkspaceSummary[]>('/workspaces'),
    retry: false,
  });
  useQuery({
    queryKey: ['me'],
    queryFn: () => api<CurrentUser>('/auth/me'),
    initialData: user,
    retry: false,
    refetchInterval: 60000,
  });
  useEffect(() => {
    const expired = () => {
      client.clear();
      router.replace('/login');
      router.refresh();
    };
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, [client, router]);
  const logout = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      client.clear();
      router.replace('/login');
      router.refresh();
    },
  });
  const active =
    workspaces.data?.find((workspace) => workspace.id === selectedId) ?? workspaces.data?.[0];
  useEffect(() => {
    if (workspaces.data?.length === 0 && path !== '/onboarding') router.replace('/onboarding');
  }, [workspaces.data, path, router]);
  return (
    <WorkspaceContext.Provider value={{ user, active, workspaces: workspaces.data ?? [], select }}>
      <div className="app-layout">
        <aside className="sidebar" data-open={open}>
          <div className="flex items-center justify-between">
            <Brand href="/dashboard" />
            <button
              type="button"
              className="menu-toggle"
              aria-label="Toggle navigation"
              aria-expanded={open}
              aria-controls="app-navigation"
              onClick={() => setOpen(!open)}
            >
              <Icon name="menu" />
            </button>
          </div>
          <div className="sidebar-body" id="app-navigation">
            <div className="mt-7">
              <label className="eyebrow" htmlFor="workspace-select">
                WORKSPACE
              </label>
              <select
                id="workspace-select"
                className="mt-3"
                value={active?.id ?? ''}
                onChange={(event) => {
                  select(event.target.value);
                  setOpen(false);
                  if (path.startsWith('/endpoints/')) router.replace('/endpoints');
                  if (path.startsWith('/events/')) router.replace('/events');
                }}
                disabled={!workspaces.data?.length}
              >
                <option value="" disabled>
                  Select a workspace
                </option>
                {workspaces.data?.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
            </div>
            <nav className="nav-stack" aria-label="Main navigation">
              {navigation.map(([href, icon, label]) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  aria-current={path === href || path.startsWith(href + '/') ? 'page' : undefined}
                >
                  <Icon name={icon} />
                  {label}
                </Link>
              ))}
            </nav>
            <details className="profile">
              <summary>
                <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
                <span>
                  {user.name}
                  <small className="block muted">Personal account</small>
                </span>
                <span aria-hidden="true">⌄</span>
              </summary>
              <p className="my-3 break-all text-xs muted">{user.email}</p>
              <button
                className="button secondary w-full"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
              >
                Sign out
              </button>
              {logout.isError && (
                <p role="alert" className="field-error">
                  {logout.error.message}
                </p>
              )}
            </details>
          </div>
        </aside>
        <div className="app-main">
          <header className="app-topbar">
            <span className="muted">
              Workspace /{' '}
              <span className="text-slate-200">{active?.name ?? 'Getting started'}</span>
            </span>
            <div className="flex items-center gap-2">
              {active && <LiveMonitor key={active.id} workspaceId={active.id} />}
              <ThemeToggle />
            </div>
          </header>
          <main className="content-area">
            {workspaces.isPending ? (
              <p role="status" className="muted">
                Loading your workspaces…
              </p>
            ) : workspaces.isError ? (
              <div role="alert" className="error-box">
                <p>{workspaces.error.message}</p>
                <button className="button secondary mt-4" onClick={() => void workspaces.refetch()}>
                  Try again
                </button>
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}
