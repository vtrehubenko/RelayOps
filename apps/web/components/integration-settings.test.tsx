// @vitest-environment jsdom
import React from 'react';
import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import IntegrationsPage from '../app/(protected)/integrations/page';
import { EndpointForm } from './endpoint-forms';

const active = vi.hoisted(() => ({ id: 'alpha', role: 'OWNER' }));
vi.mock('./app-shell', () => ({ useWorkspace: () => ({ active }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  active.role = 'OWNER';
  active.id = 'alpha';
});
function setup() {
  let issued = false;
  const key = {
    id: 'key-1234',
    name: 'Reporting',
    scopes: ['events:read'],
    createdAt: '2026-01-01',
    revokedAt: null as string | null,
  };
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    if (path.endsWith('/notifications')) {
      const data = JSON.parse(String(init.body ?? '{}'));
      return Response.json({ inApp: data.inApp ?? true, slackConfigured: !!data.slackWebhook });
    }
    if (path.endsWith('/revoke')) {
      key.revokedAt = '2026-01-02';
      return new Response(null, { status: 204 });
    }
    if (init.method === 'POST') {
      issued = true;
      return Response.json({ ...key, token: 'one-time-value' });
    }
    return Response.json(issued ? [key] : []);
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient();
  const view = () => (
    <QueryClientProvider client={client}>
      <IntegrationsPage />
    </QueryClientProvider>
  );
  const page = render(view());
  return { fetch, client, rerender: () => page.rerender(view()) };
}
it('requires scopes, shows the token once and confirms revocation', async () => {
  const { client, fetch } = setup();
  await screen.findByText('No keys yet.');
  await userEvent.type(screen.getByLabelText('Key name'), 'Reporting');
  await userEvent.click(screen.getByText('Create key'));
  expect(screen.getByRole('alert').textContent).toContain('scope');
  await userEvent.click(screen.getByLabelText('events:read'));
  await userEvent.click(screen.getByText('Create key'));
  await screen.findByDisplayValue('one-time-value');
  expect(fetch).toHaveBeenCalledWith(
    '/api/workspaces/alpha/api-keys',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Reporting', scopes: ['events:read'] }),
    }),
  );
  expect(JSON.stringify(client.getQueriesData({}))).not.toContain('one-time-value');
  await userEvent.click(screen.getByText('Hide key'));
  expect(screen.queryByDisplayValue('one-time-value')).toBeNull();
  await userEvent.click(await screen.findByText('Revoke'));
  await userEvent.click(screen.getByText('Confirm revoke'));
  await screen.findByText('Revoked');
});
it('validates, saves and disconnects Slack without putting the webhook in query state', async () => {
  const { client } = setup();
  const field = await screen.findByLabelText('Slack webhook URL');
  await userEvent.click(screen.getByText('Connect Slack'));
  expect(screen.getByRole('alert').textContent).toContain('valid Slack');
  const url = 'https://hooks.slack.com/services/example/team/fixture';
  await userEvent.type(field, url);
  await userEvent.click(screen.getByText('Connect Slack'));
  await screen.findByText('Configured');
  expect((field as HTMLInputElement).value).toBe('');
  expect(JSON.stringify(client.getQueriesData({}))).not.toContain(url);
  await userEvent.click(screen.getByText('Disconnect Slack'));
  await screen.findByText('Optional');
  const toggle = screen.getByLabelText('In-app notifications') as HTMLInputElement;
  await userEvent.click(toggle);
  await waitFor(() => expect(toggle.checked).toBe(false));
});
it('does not request owner settings for members', () => {
  active.role = 'MEMBER';
  const { fetch } = setup();
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByText('Create key')).toBeNull();
});
it('requires a secret for provider endpoints', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EndpointForm workspaceId="alpha" />
    </QueryClientProvider>,
  );
  await userEvent.type(screen.getByLabelText('Endpoint name'), 'Billing');
  await userEvent.selectOptions(screen.getByRole('combobox'), 'STRIPE');
  await userEvent.click(screen.getByText('Create endpoint'));
  await screen.findByText('A signing secret is required for this provider.');
  expect(fetch).not.toHaveBeenCalled();
});
