// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DashboardPage from '../app/(protected)/dashboard/page';
import { ActivityPage } from './delivery-activity';
import { ThemeToggle } from './theme-toggle';
const state = vi.hoisted(() => ({ id: 'alpha', role: 'MEMBER' }));
vi.mock('./app-shell', () => ({ useWorkspace: () => ({ active: state }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.id = 'alpha';
  delete document.documentElement.dataset.theme;
});
function show(child: React.ReactNode) {
  const client = new QueryClient();
  const wrap = () => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  const view = render(wrap());
  return () =>
    view.rerender(
      <QueryClientProvider client={client}>
        <DashboardPage />
      </QueryClientProvider>,
    );
}
describe('workspace dashboard', () => {
  it('switches real totals and distinguishes missing measurements from zero', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        const empty = path.includes('/beta/');
        return Response.json(
          path.endsWith('/dashboard')
            ? {
                receivedEvents: empty ? 0 : 88,
                successfulDeliveries: empty ? 0 : 3,
                failedDeliveries: empty ? 0 : 1,
                successRate: empty ? null : 75,
                averageResponseMs: empty ? null : 0,
                activeEndpoints: 1,
                pendingJobs: 0,
                traffic: [],
              }
            : { items: [], nextCursor: null },
        );
      }),
    );
    const rerender = show(<DashboardPage />);
    expect(await screen.findByText('75.0%')).toBeTruthy();
    expect(screen.getByText('0 ms')).toBeTruthy();
    state.id = 'beta';
    rerender();
    await screen.findByText('No completed deliveries yet.');
    expect(screen.queryByText('88')).toBeNull();
    expect(screen.queryByText('0 ms')).toBeNull();
  });
  it('keeps failure filtering and sort order while searching and paging', async () => {
    const fetch = vi.fn(async (path: string) =>
      Response.json({ items: [], nextCursor: path.includes('cursor') ? null : 'next-id' }),
    );
    vi.stubGlobal('fetch', fetch);
    show(<ActivityPage initialFilter="failed" />);
    await screen.findByText('No matching deliveries.');
    await userEvent.selectOptions(screen.getByRole('combobox'), 'asc');
    await userEvent.type(screen.getByRole('searchbox'), 'Billing');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByText('Page 2');
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/workspaces/alpha/deliveries?order=asc&limit=20&filter=failed&search=Billing&cursor=next-id',
      expect.any(Object),
    );
  });
  it('switches both color schemes using the keyboard', async () => {
    show(<ThemeToggle />);
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(document.documentElement.dataset.theme).toBe('light');
    await user.keyboard('{Enter}');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
