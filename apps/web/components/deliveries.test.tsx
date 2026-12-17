// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DeliveryHistory } from './delivery-history';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const delivery = {
  id: 'delivery-one',
  eventId: 'event-one',
  destinationId: 'target',
  destinationName: 'Billing receiver',
  url: 'https://receiver.example/hook',
  status: 'FAILED',
  attemptCount: 1,
  maxAttempts: 5,
  cycleAttempts: 1,
  nextAttemptAt: null,
  createdAt: '2026-12-14T12:00:00Z',
  startedAt: '2026-12-14T12:00:01Z',
  finishedAt: '2026-12-14T12:00:02Z',
};
const page = { deliveryEnabled: true, items: [delivery], nextCursor: null };
function renderHistory(owner = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <DeliveryHistory workspaceId="alpha" eventId="event-one" owner={owner} />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
describe('delivery history UI', () => {
  it('hides replay for a failed delivery whose payload has expired', async () => {
    const expired = { ...delivery, payloadPurgedAt: '2026-12-17T00:00:00Z' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ...page, items: [expired] }))),
    );
    renderHistory(true);
    await screen.findByText('Payload expired. Replay is unavailable.');
    expect(screen.queryByRole('button', { name: 'Replay delivery' })).toBeNull();
  });
  it.each([false, true])(
    'explains empty deliveries with activation %s',
    async (deliveryEnabled) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ deliveryEnabled, items: [], nextCursor: null })),
        ),
      );
      renderHistory();
      expect(
        await screen.findByText(
          deliveryEnabled ? /No active destinations/ : /Delivery was disabled/,
        ),
      ).toBeTruthy();
    },
  );
  it('shows real attempts and distinguishes failure classification from scheduled retries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(
            JSON.stringify(
              path.includes('/events/')
                ? page
                : {
                    ...delivery,
                    attemptsTruncated: false,
                    attempts: [
                      {
                        id: 'attempt',
                        number: 1,
                        startedAt: delivery.startedAt,
                        finishedAt: delivery.finishedAt,
                        statusCode: 503,
                        durationMs: 120,
                        errorCode: 'HTTP_ERROR',
                        retryable: true,
                      },
                    ],
                  },
            ),
          ),
      ),
    );
    renderHistory();
    await userEvent.click(
      await screen.findByRole('button', { name: 'View attempts for Billing receiver' }),
    );
    expect(await screen.findByText('HTTP 503 · 120 ms')).toBeTruthy();
    expect(screen.getByText('Retryable failure.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Replay delivery' })).toBeNull();
    expect(screen.getByText('Current status: FAILED')).toBeTruthy();
  });
  it.each([
    ['DEAD_LETTERED', 'Replay', 'replay', 'PENDING'],
    ['RETRY_SCHEDULED', 'Cancel', 'cancel', 'CANCELLED'],
  ])(
    'confirms owner actions on %s and refreshes the state',
    async (status, label, action, result) => {
      let updated = false;
      const fetch = vi.fn(async (_path: string, init: RequestInit) => {
        if (init.method === 'POST') {
          updated = true;
          return new Response(null, { status: 204 });
        }
        return new Response(
          JSON.stringify({
            ...page,
            items: [
              {
                ...delivery,
                status: updated ? result : status,
                nextAttemptAt:
                  !updated && status === 'RETRY_SCHEDULED' ? delivery.finishedAt : null,
              },
            ],
          }),
        );
      });
      vi.stubGlobal('fetch', fetch);
      renderHistory(true);
      await userEvent.click(await screen.findByRole('button', { name: label + ' delivery' }));
      expect(updated).toBe(false);
      if (action === 'cancel') expect(screen.getByText(/Next retry/)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Confirm ' + action }));
      expect(await screen.findByText(result)).toBeTruthy();
      expect(fetch).toHaveBeenCalledWith(
        '/api/workspaces/alpha/deliveries/delivery-one/' + action,
        expect.objectContaining({ method: 'POST', body: '{"attemptCount":1}' }),
      );
    },
  );
  it('paginates deliveries and clears the previous tenant selection on workspace change', async () => {
    const fetch = vi.fn(
      async (path: string) =>
        new Response(
          JSON.stringify(
            path.includes('/beta/')
              ? { deliveryEnabled: true, items: [], nextCursor: null }
              : path.includes('cursor=')
                ? {
                    ...page,
                    items: [{ ...delivery, id: 'two', destinationName: 'Second receiver' }],
                  }
                : { ...page, nextCursor: 'delivery-one' },
          ),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const { rerender, client } = renderHistory();
    await userEvent.click(await screen.findByRole('button', { name: 'Next deliveries' }));
    expect(await screen.findByText('Second receiver')).toBeTruthy();
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/workspaces/alpha/events/event-one/deliveries?limit=25&cursor=delivery-one',
      expect.any(Object),
    );
    rerender(
      <QueryClientProvider client={client}>
        <DeliveryHistory workspaceId="beta" eventId="event-one" />
      </QueryClientProvider>,
    );
    await screen.findByText(/No active destinations/);
    expect(screen.queryByText('Second receiver')).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/workspaces/beta/events/event-one/deliveries?limit=25',
      expect.any(Object),
    );
  });
  it('recovers list and attempt errors through independent refresh actions', async () => {
    let listFailed = true;
    let attemptFailed = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        const list = path.includes('/events/');
        if (list ? listFailed : attemptFailed)
          return new Response(JSON.stringify({ message: 'Delivery storage unavailable' }), {
            status: 503,
          });
        return new Response(
          JSON.stringify(
            list
              ? page
              : { ...delivery, status: 'PENDING', attempts: [], attemptsTruncated: false },
          ),
        );
      }),
    );
    renderHistory();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Delivery storage unavailable',
    );
    listFailed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh deliveries' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'View attempts for Billing receiver' }),
    );
    await screen.findByRole('alert');
    attemptFailed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh attempts' }));
    expect(await screen.findByText(/Waiting for the delivery worker/)).toBeTruthy();
  });
});
