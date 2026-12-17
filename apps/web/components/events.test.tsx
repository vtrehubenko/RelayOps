// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EventHistory, EventDetail } from './event-history';

const state = vi.hoisted(() => ({ active: { id: 'alpha' } }));
vi.mock('./app-shell', () => ({ useWorkspace: () => ({ active: state.active }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  state.active = { id: 'alpha' };
});
function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}
const event = {
  id: 'event-one',
  endpointId: 'source',
  endpointName: 'Billing',
  receivedAt: '2026-12-12T12:00:00Z',
  contentType: 'application/json',
  bodySize: 24,
  bodyFormat: 'JSON',
  signatureVerified: true,
  hasIdempotencyKey: true,
};
describe('event history UI', () => {
  it('paginates and resets the cursor when changing endpoint filters', async () => {
    const fetch = vi.fn(
      async (path: string) =>
        new Response(
          JSON.stringify(
            path.endsWith('/endpoints')
              ? [{ id: 'source', name: 'Billing' }]
              : path.includes('cursor=')
                ? {
                    items: [{ ...event, id: 'event-two', endpointName: 'Older event' }],
                    nextCursor: null,
                  }
                : { items: [event], nextCursor: 'event-one' },
          ),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    render(
      <QueryClientProvider client={client()}>
        <EventHistory />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Billing' });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'Older event' });
    expect(screen.getByText('Page 2')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Endpoint'), 'source');
    await screen.findByRole('heading', { name: 'Billing' });
    expect(screen.getByText('Page 1')).toBeTruthy();
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/workspaces/alpha/events?limit=25&endpointId=source',
      expect.any(Object),
    );
    await userEvent.selectOptions(screen.getByLabelText('Delivery outcome'), 'failed');
    await screen.findByText('DELIVERY FAILED');
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/workspaces/alpha/events?limit=25&endpointId=source&failedOnly=true',
      expect.any(Object),
    );
  });
  it('clears the previous workspace history and selected filter when switching', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(
            JSON.stringify(
              path.endsWith('/endpoints')
                ? [{ id: 'source', name: 'Billing' }]
                : path.includes('/alpha/')
                  ? { items: [event], nextCursor: null }
                  : { items: [], nextCursor: null },
            ),
          ),
      ),
    );
    const queryClient = client();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <EventHistory />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Billing' });
    await userEvent.selectOptions(screen.getByLabelText('Endpoint'), 'source');
    state.active = { id: 'beta' };
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <EventHistory />
      </QueryClientProvider>,
    );
    await screen.findByText('No events received');
    expect(screen.queryByRole('heading', { name: 'Billing' })).toBeNull();
    expect((screen.getByLabelText('Endpoint') as HTMLSelectElement).value).toBe('');
  });
  it('renders untrusted payload markup as text and displays redacted headers', async () => {
    const body = '<img src=x onerror="alert(1)"><script>evil()</script>';
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(
            JSON.stringify(
              path.includes('/deliveries?')
                ? { deliveryEnabled: false, items: [], nextCursor: null }
                : {
                    ...event,
                    bodyText: body,
                    bodyBase64: '',
                    bodySha256: 'abc',
                    headers: { authorization: '[REDACTED]' },
                  },
            ),
          ),
      ),
    );
    const view = render(
      <QueryClientProvider client={client()}>
        <EventDetail eventId="event-one" />
      </QueryClientProvider>,
    );
    expect((await screen.findByTestId('event-payload')).textContent).toBe(body);
    expect(view.container.querySelector('img, script')).toBeNull();
    expect(screen.getByText(/\[REDACTED\]/)).toBeTruthy();
    expect(await screen.findByText(/Delivery was disabled when this event/)).toBeTruthy();
  });
  it('explains expired payloads without displaying a body or replay action', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(
            JSON.stringify(
              path.includes('/deliveries?')
                ? { deliveryEnabled: true, items: [], nextCursor: null }
                : {
                    ...event,
                    headers: {},
                    bodyText: null,
                    bodyBase64: null,
                    payloadPurgedAt: '2026-01-01T00:00:00Z',
                  },
            ),
          ),
      ),
    );
    render(
      <QueryClientProvider client={client()}>
        <EventDetail eventId="event-one" />
      </QueryClientProvider>,
    );
    await screen.findByText('Payload expired');
    expect(screen.queryByTestId('event-payload')).toBeNull();
    expect(screen.queryByRole('button', { name: /replay/i })).toBeNull();
  });
  it('displays binary payloads as base64', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(
            JSON.stringify(
              path.includes('/deliveries?')
                ? { deliveryEnabled: false, items: [], nextCursor: null }
                : {
                    ...event,
                    bodyFormat: 'BINARY',
                    bodyText: null,
                    bodyBase64: '/wA=',
                    bodySha256: 'abc',
                    headers: {},
                  },
            ),
          ),
      ),
    );
    render(
      <QueryClientProvider client={client()}>
        <EventDetail eventId="event-one" />
      </QueryClientProvider>,
    );
    expect((await screen.findByTestId('event-payload')).textContent).toBe('/wA=');
    expect(screen.getByText('Payload (base64)')).toBeTruthy();
  });
  it('shows history errors and retries without displaying stale rows', async () => {
    let failed = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        path.endsWith('/endpoints')
          ? new Response('[]')
          : failed
            ? new Response(JSON.stringify({ message: 'Storage unavailable' }), { status: 503 })
            : new Response(JSON.stringify({ items: [event], nextCursor: null })),
      ),
    );
    render(
      <QueryClientProvider client={client()}>
        <EventHistory />
      </QueryClientProvider>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('Storage unavailable');
    failed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Billing' })).toBeTruthy());
  });
});
