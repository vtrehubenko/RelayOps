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
  createdAt: '2026-12-14T12:00:00Z',
  startedAt: '2026-12-14T12:00:01Z',
  finishedAt: '2026-12-14T12:00:02Z',
};
const page = { deliveryEnabled: true, items: [delivery], nextCursor: null };
function renderHistory() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <DeliveryHistory workspaceId="alpha" eventId="event-one" />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
describe('delivery history UI', () => {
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
    expect(screen.getByText(/Automatic retries are not enabled/)).toBeTruthy();
    expect(screen.getByText('Current status: FAILED')).toBeTruthy();
  });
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
