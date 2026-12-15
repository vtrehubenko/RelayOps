// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AnalyticsReport } from '@relayops/shared';
import AnalyticsPage from '../../app/(protected)/analytics/page';

const active = vi.hoisted(() => ({ id: 'alpha' }));
vi.mock('../app-shell', () => ({ useWorkspace: () => ({ active }) }));
const endpointId = 'bdb99fa9-4360-4798-a9af-d0c861e80c4b';
const empty = { events: 0, successful: 0, failed: 0, successRate: null };
const totals = { events: 12, successful: 0, failed: 1, successRate: 0 };
const data: AnalyticsReport = {
  totals,
  days: [
    { day: '2024-01-01', ...empty },
    { day: '2024-01-02', ...totals },
  ],
  endpoints: [{ endpointId, name: 'Checkout', successful: 0, failed: 1, failureRate: 100 }],
  latency: { samples: 1, averageMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 },
  httpErrors: [{ statusCode: 503, count: 1 }],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  active.id = 'alpha';
});

function setup() {
  const client = new QueryClient();
  const fetch = vi.fn(async (path: string) => {
    if (path.endsWith('/endpoints')) return Response.json([{ id: endpointId, name: 'Checkout' }]);
    if (path.includes('/beta/'))
      return Response.json({
        totals: empty,
        latency: { samples: 0 },
        endpoints: [],
        days: [],
        httpErrors: [],
      });
    return Response.json(data);
  });
  vi.stubGlobal('fetch', fetch);
  const page = () => (
    <QueryClientProvider client={client}>
      <AnalyticsPage />
    </QueryClientProvider>
  );
  const view = render(page());
  return { fetch, refresh: () => view.rerender(page()) };
}

describe('analytics', () => {
  it('distinguishes zero from missing rates and exports daily results', async () => {
    setup();
    const slider = await screen.findByRole('slider');
    expect(slider.getAttribute('aria-valuetext')).toContain('0.0% success');
    expect(screen.getAllByText('0 ms')).toHaveLength(5);
    expect(screen.getByText('HTTP 503')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Checkout' }).getAttribute('href')).toBe(
      '/endpoints/' + endpointId,
    );
    slider.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(slider.getAttribute('aria-valuetext')).toContain('No completed deliveries');
    const csv = screen.getByRole('link', { name: /Download CSV/ }).getAttribute('href')!;
    expect(decodeURIComponent(csv)).toContain('2024-01-01,0,0,0,\r\n2024-01-02,12,0,1,0.00');
  });
  it('validates inclusive windows before requesting the filtered report and resets across workspaces', async () => {
    const { fetch, refresh } = setup();
    await screen.findByRole('slider');
    await userEvent.selectOptions(screen.getByRole('combobox'), endpointId);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2024-01-01' } });
    fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2025-01-01' } });
    expect(screen.getByRole('alert').textContent).toContain('366 days');
    expect(fetch).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2024-01-02' } });
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await screen.findByRole('slider');
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/workspaces/alpha/analytics?from=2024-01-01&to=2024-01-02&endpointId=' + endpointId,
      expect.any(Object),
    );
    await userEvent.click(screen.getByRole('button', { name: '7 days' }));
    await screen.findByRole('slider');
    const url = new URL(fetch.mock.calls.at(-1)![0], 'http://localhost');
    expect(url.searchParams.get('endpointId')).toBe(endpointId);
    expect(
      Date.parse(url.searchParams.get('to')!) - Date.parse(url.searchParams.get('from')!),
    ).toBe(6 * 86400000);
    active.id = 'beta';
    refresh();
    await screen.findByText('No activity in this range');
    expect(screen.queryByText('HTTP 503')).toBeNull();
    expect(screen.queryByRole('link', { name: /Download CSV/ })).toBeNull();
    expect(fetch.mock.calls.at(-1)![0]).not.toContain('endpointId');
  });
  it('recovers after a failed report request', async () => {
    const { fetch } = setup();
    await screen.findByRole('slider');
    fetch.mockResolvedValueOnce(Response.json({ message: 'Report unavailable.' }, { status: 503 }));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Report unavailable.');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByRole('slider');
  });
});
