// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EndpointForm, DestinationForm } from './endpoint-forms';
import { EndpointList, EndpointDetails } from './endpoint-manager';
import type { EndpointSummary } from '@relayops/shared';

const state = vi.hoisted(() => ({ active: { id: 'alpha', role: 'OWNER' }, push: vi.fn() }));
vi.mock('./app-shell', () => ({ useWorkspace: () => ({ active: state.active }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  state.active = { id: 'alpha', role: 'OWNER' };
});
function renderClient(child: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
}
const endpoint: EndpointSummary = {
  provider: 'GENERIC',
  id: 'source',
  workspaceId: 'alpha',
  name: 'Billing',
  ingestionUrl: 'https://relay.example.com/ingest/unique',
  isActive: true,
  hasSigningSecret: true,
  createdAt: '',
  updatedAt: '',
};

describe('endpoint configuration UI', () => {
  it('validates creation and sends the secret only in the creation request', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(endpoint)));
    vi.stubGlobal('fetch', fetch);
    const created = vi.fn();
    renderClient(<EndpointForm workspaceId="alpha" onCreated={created} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create endpoint' }));
    expect(await screen.findByText('Use at least 2 characters')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Endpoint name'), 'Billing');
    await userEvent.type(
      screen.getByLabelText('Signing secret (optional)'),
      'Provider signing secret',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create endpoint' }));
    await waitFor(() => expect(created).toHaveBeenCalledWith(endpoint));
    expect(fetch).toHaveBeenCalledWith(
      '/api/workspaces/alpha/endpoints',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: 'Billing',
          provider: 'GENERIC',
          signingSecret: 'Provider signing secret',
        }),
      }),
    );
    expect((screen.getByLabelText('Signing secret (optional)') as HTMLInputElement).value).toBe('');
  });
  it('preserves the existing secret when editing only the name', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ ...endpoint, name: 'Renamed' })));
    vi.stubGlobal('fetch', fetch);
    renderClient(<EndpointForm workspaceId="alpha" endpoint={endpoint} />);
    expect(
      (screen.getByLabelText('Replace signing secret (optional)') as HTMLInputElement).value,
    ).toBe('');
    await userEvent.clear(screen.getByLabelText('Endpoint name'));
    await userEvent.type(screen.getByLabelText('Endpoint name'), 'Renamed');
    await userEvent.click(screen.getByRole('button', { name: 'Save endpoint' }));
    await screen.findByText('Endpoint settings saved.');
    expect(fetch).toHaveBeenCalledWith(
      '/api/workspaces/alpha/endpoints/source',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Renamed' }) }),
    );
  });
  it('validates destination URLs and displays server rejection without losing input', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          message: 'Destination must resolve exclusively to public IP addresses.',
        }),
        { status: 400 },
      ),
    );
    vi.stubGlobal('fetch', fetch);
    renderClient(<DestinationForm workspaceId="alpha" endpointId="source" />);
    await userEvent.type(screen.getByLabelText('Destination name'), 'Billing target');
    await userEvent.type(screen.getByLabelText('Destination URL'), 'http://example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Add destination' }));
    expect(
      await screen.findByText(
        'Use a public HTTPS URL on port 443 without credentials or a fragment',
      ),
    ).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText('Destination URL'));
    await userEvent.type(screen.getByLabelText('Destination URL'), 'https://example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Add destination' }));
    expect((await screen.findByRole('alert')).textContent).toContain('public IP addresses');
    expect((screen.getByLabelText('Destination URL') as HTMLInputElement).value).toBe(
      'https://example.com',
    );
  });
  it('adds a destination and resets the creation form', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ id: 'target', name: 'Target', url: 'https://example.com/events' }),
        ),
      );
    vi.stubGlobal('fetch', fetch);
    renderClient(<DestinationForm workspaceId="alpha" endpointId="source" />);
    await userEvent.type(screen.getByLabelText('Destination name'), 'Target');
    await userEvent.type(screen.getByLabelText('Destination URL'), 'https://example.com/events');
    await userEvent.click(screen.getByRole('button', { name: 'Add destination' }));
    await screen.findByText('Destination saved.');
    expect(fetch).toHaveBeenCalledWith(
      '/api/workspaces/alpha/endpoints/source/destinations',
      expect.objectContaining({ method: 'POST' }),
    );
    expect((screen.getByLabelText('Destination URL') as HTMLInputElement).value).toBe('');
  });
  it('uses separate workspace query keys and clears unsaved forms on workspace change', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(JSON.stringify(path.includes('/alpha/') ? [endpoint] : [])),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={client}>
        <EndpointList />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Billing' });
    await userEvent.type(screen.getByLabelText('Endpoint name'), 'Unsaved source');
    state.active = { id: 'beta', role: 'OWNER' };
    view.rerender(
      <QueryClientProvider client={client}>
        <EndpointList />
      </QueryClientProvider>,
    );
    await screen.findByText('No endpoints yet');
    expect(screen.queryByRole('heading', { name: 'Billing' })).toBeNull();
    expect((screen.getByLabelText('Endpoint name') as HTMLInputElement).value).toBe('');
  });
  it('shows members configuration without write controls', async () => {
    state.active.role = 'MEMBER';
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(JSON.stringify(path.endsWith('/destinations') ? [] : endpoint)),
      ),
    );
    renderClient(<EndpointDetails endpointId="source" />);
    await screen.findByText('Only workspace owners may change configuration.');
    expect(screen.getByText('Configured (hidden)', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save endpoint' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add destination' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deactivate endpoint' })).toBeNull();
  });
});
