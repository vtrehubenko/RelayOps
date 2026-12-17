// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { LiveMonitor } from './live-monitor';

const alpha = 'a5f4b996-d3ae-4a46-922d-c46926696f88';
const beta = '3fd3808d-fc00-4323-9c44-ea77964cd137';
const eventId = 'bdb99fa9-4360-4798-a9af-d0c861e80c4b';
const connections: Socket[] = [];
class Socket {
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  constructor(readonly url: string) {
    connections.push(this);
  }
  close = vi.fn((code = 1006) => this.onclose?.({ code }));
  message(type: string, workspaceId = alpha) {
    this.onmessage?.({
      data: JSON.stringify({
        workspaceId,
        type,
        ...(type === 'event' || type === 'failure' ? { eventId } : {}),
      }),
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
});
afterEach(() => {
  cleanup();
  connections.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function advance(ms = 300) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const read = vi.fn(async () => 'server');
  function Panel({ id }: { id: string }) {
    const data = useQuery({ queryKey: ['dashboard', id], queryFn: read });
    return <p>{data.data}</p>;
  }
  const view = (id: string) => (
    <QueryClientProvider client={client}>
      <LiveMonitor key={id} workspaceId={id} />
      <Panel id={id} />
    </QueryClientProvider>
  );
  const result = render(view(alpha));
  return { client, read, change: () => result.rerender(view(beta)), unmount: result.unmount };
}
describe('live workspace subscriptions', () => {
  it('coalesces updates, refreshes the active dashboard and links only local events', async () => {
    const { client, read } = mount();
    client.setQueryData(['delivery', alpha, 'attempt'], 'old');
    client.setQueryData(['dashboard', beta], 'other');
    await advance();
    const socket = connections[0]!;
    expect(socket.url).toBe('ws://' + location.host + '/api/live/' + alpha);
    act(() => socket.message('ready'));
    await advance();
    expect(screen.getByRole('status').textContent).toContain('Live');
    read.mockClear();
    act(() => socket.message('event', beta));
    await advance();
    expect(read).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
    act(() => {
      socket.message('event');
      socket.message('delivery');
      socket.message('delivery');
    });
    await advance();
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/events/' + eventId);
    expect(client.getQueryState(['delivery', alpha, 'attempt'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['dashboard', beta])?.isInvalidated).toBe(false);
    await advance(6100);
    expect(screen.queryByRole('link')).toBeNull();
    act(() => socket.message('failure'));
    expect(screen.getByRole('link', { name: /Delivery failed/ }).getAttribute('href')).toBe(
      '/events/' + eventId,
    );
  });
  it('reconnects, reconciles missed changes and discards old workspace listeners', async () => {
    const { change, unmount, read } = mount();
    await advance();
    act(() => connections[0]!.close());
    expect(screen.getByRole('status').textContent).toContain('Reconnecting');
    await advance(1100);
    read.mockClear();
    act(() => connections[1]!.message('ready'));
    await advance();
    expect(read).toHaveBeenCalledTimes(1);
    change();
    expect(connections[1]!.close).toHaveBeenCalled();
    expect(connections[2]!.url).toContain(beta);
    act(() => connections[1]!.message('event'));
    expect(screen.queryByRole('link')).toBeNull();
    unmount();
    await advance(35000);
    expect(connections).toHaveLength(3);
  });
  it('drops cached workspace data on loss of access', async () => {
    const { client } = mount();
    await advance();
    client.setQueryData(['event', alpha, eventId], 'private');
    client.setQueryData(['workspaces'], [alpha]);
    act(() => connections[0]!.close(4003));
    expect(client.getQueryData(['event', alpha, eventId])).toBeUndefined();
    expect(client.getQueryState(['workspaces'])?.isInvalidated).toBe(true);
  });
});
