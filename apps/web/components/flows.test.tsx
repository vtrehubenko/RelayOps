// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthForm } from './auth-form';
import { WorkspaceForm } from './workspace-form';
import { AppShell, useWorkspace } from './app-shell';

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/dashboard' }));
vi.mock('./live-monitor', () => ({ LiveMonitor: () => null }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function renderWithClient(child: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
  return client;
}
const user = { id: 'user-id', email: 'alice@example.com', name: 'Alice' };
describe('authentication and workspace UI', () => {
  it('validates registration before making an HTTP request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    renderWithClient(<AuthForm mode="register" />);
    await userEvent.click(screen.getByRole('button', { name: /Create account/ }));
    expect(await screen.findByText('Enter your name')).toBeTruthy();
    expect(screen.getByText('Use at least 12 characters')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('submits registration and enters onboarding with fresh cached identity', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(user)));
    vi.stubGlobal('fetch', fetch);
    const client = renderWithClient(<AuthForm mode="register" />);
    client.setQueryData(['old-workspace'], { secret: 'old-user-data' });
    await userEvent.type(screen.getByLabelText('Full name'), 'Alice');
    await userEvent.type(screen.getByLabelText('Email address'), 'ALICE@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'Long passphrase 123');
    await userEvent.click(screen.getByRole('button', { name: /Create account/ }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/onboarding'));
    expect(client.getQueryData(['old-workspace'])).toBeUndefined();
    expect(client.getQueryData(['me'])).toEqual(user);
    expect(fetch).toHaveBeenCalledWith(
      '/api/auth/register',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({
          email: 'alice@example.com',
          password: 'Long passphrase 123',
          name: 'Alice',
        }),
      }),
    );
  });
  it('opens the dashboard after a successful login', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(user))));
    renderWithClient(<AuthForm mode="login" />);
    await userEvent.type(screen.getByLabelText('Email address'), user.email);
    await userEvent.type(screen.getByLabelText('Password'), 'Long passphrase 123');
    await userEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/dashboard'));
  });
  it('shows login failures without navigating', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ message: 'Invalid email or password.' }), { status: 401 }),
        ),
    );
    renderWithClient(<AuthForm mode="login" />);
    await userEvent.type(screen.getByLabelText('Email address'), user.email);
    await userEvent.type(screen.getByLabelText('Password'), 'Wrong passphrase 123');
    await userEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Invalid email or password.');
    expect(router.replace).not.toHaveBeenCalled();
  });
  it('validates workspace input then creates a workspace through the API', async () => {
    const created = {
      id: 'workspace-id',
      name: 'Engineering',
      role: 'OWNER',
      slug: 'engineering',
      createdAt: new Date().toISOString(),
    };
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(created)));
    vi.stubGlobal('fetch', fetch);
    const onSuccess = vi.fn();
    renderWithClient(<WorkspaceForm onSuccess={onSuccess} />);
    await userEvent.click(screen.getByRole('button', { name: /Create workspace/ }));
    expect(await screen.findByText('Use at least 2 characters')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Workspace name'), 'Engineering');
    await userEvent.click(screen.getByRole('button', { name: /Create workspace/ }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(created));
  });
  it('switches real workspace data and clears cached data on session expiry', async () => {
    const workspaces = [
      { id: 'one', name: 'Alpha', role: 'OWNER', slug: 'alpha', createdAt: '' },
      { id: 'two', name: 'Beta', role: 'MEMBER', slug: 'beta', createdAt: '' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(JSON.stringify(path.endsWith('/me') ? user : workspaces)),
      ),
    );
    function Active() {
      const { active } = useWorkspace();
      return (
        <p data-testid="active">
          {active?.name} / {active?.role}
        </p>
      );
    }
    const client = renderWithClient(
      <AppShell user={user}>
        <Active />
      </AppShell>,
    );
    await screen.findByText('Alpha / OWNER');
    await userEvent.selectOptions(screen.getByLabelText('WORKSPACE'), 'two');
    expect(screen.getByTestId('active').textContent).toBe('Beta / MEMBER');
    window.dispatchEvent(new Event('session-expired'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(client.getQueryData(['workspaces'])).toBeUndefined();
  });
  it('sends users with no workspaces to onboarding', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => new Response(JSON.stringify(path.endsWith('/me') ? user : []))),
    );
    renderWithClient(
      <AppShell user={user}>
        <p>Protected content</p>
      </AppShell>,
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/onboarding'));
  });
  it('revokes the server session before signing out', async () => {
    const fetch = vi.fn(async (path: string) =>
      path.endsWith('/logout')
        ? new Response(null, { status: 204 })
        : new Response(
            JSON.stringify(
              path.endsWith('/me') ? user : [{ id: 'one', name: 'Alpha', role: 'OWNER' }],
            ),
          ),
    );
    vi.stubGlobal('fetch', fetch);
    renderWithClient(
      <AppShell user={user}>
        <p>Protected content</p>
      </AppShell>,
    );
    await screen.findByText('Protected content');
    await userEvent.click(screen.getByText('Alice'));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(fetch).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
