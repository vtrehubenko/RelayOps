'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { liveMessageSchema } from '@relayops/shared';
import { Icon } from './identity';

type State = 'Connecting' | 'Live' | 'Reconnecting' | 'Offline';
const activity = ['dashboard', 'events', 'activity', 'deliveries', 'delivery'];
// Refresh reports on sync and reconnect instead of recomputing percentiles per delivery.
const configuration = ['endpoints', 'destinations', 'event', 'analytics'];

export function LiveMonitor({ workspaceId }: { workspaceId: string }) {
  const client = useQueryClient();
  const [state, setState] = useState<State>('Connecting');
  const [notice, notify] = useState<{ eventId: string; failed: boolean }>();

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let attempt = 0;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let dismiss: ReturnType<typeof setTimeout> | undefined;
    let batch: ReturnType<typeof setTimeout> | undefined;
    let refreshing = false;
    const pending = new Set<string>();

    // Finish a slow HTTP refresh before requesting the next snapshot. A burst
    // of hints only needs one follow-up, and never resets the current filters.
    function schedule(includeConfig: boolean) {
      for (const key of activity) pending.add(key);
      if (includeConfig) for (const key of configuration) pending.add(key);
      if (!batch && !refreshing) batch = setTimeout(refresh, 150);
    }
    function refresh() {
      batch = undefined;
      refreshing = true;
      const keys = new Set(pending);
      pending.clear();
      void client
        .invalidateQueries(
          {
            predicate: ({ queryKey }) =>
              queryKey[1] === workspaceId && keys.has(String(queryKey[0])),
          },
          { cancelRefetch: false },
        )
        .finally(() => {
          refreshing = false;
          if (!stopped && pending.size) schedule(false);
        });
    }
    function retry() {
      if (stopped) return;
      if (!navigator.onLine) {
        setState('Offline');
        return;
      }
      setState('Reconnecting');
      const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5));
      reconnect = setTimeout(connect, Math.round(delay * (0.75 + 0.25 * Math.random())));
    }
    function connect() {
      clearTimeout(reconnect);
      if (stopped || socket) return;
      if (!navigator.onLine) {
        setState('Offline');
        return;
      }
      const url = new URL('/api/live/' + workspaceId, window.location.href);
      url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        socket = new WebSocket(url.toString());
      } catch {
        retry();
        return;
      }
      const connection = socket;
      deadline = setTimeout(() => connection.close(), 10000);
      connection.onmessage = ({ data }) => {
        if (stopped || connection !== socket || typeof data !== 'string') return;
        try {
          const parsed = liveMessageSchema.safeParse(JSON.parse(data));
          if (!parsed.success || parsed.data.workspaceId !== workspaceId) return;
          const message = parsed.data;
          clearTimeout(deadline);
          deadline = setTimeout(() => connection.close(), 75000);
          if (message.type === 'ready') {
            attempt = 0;
            setState('Live');
          }
          if ((message.type === 'event' || message.type === 'failure') && message.eventId) {
            notify({ eventId: message.eventId, failed: message.type === 'failure' });
            clearTimeout(dismiss);
            dismiss = setTimeout(() => notify(undefined), 6000);
          }
          schedule(
            message.type === 'ready' || message.type === 'sync' || message.type === 'configuration',
          );
        } catch {
          /* Unknown frames are never rendered. */
        }
      };
      connection.onclose = ({ code }) => {
        if (stopped || socket !== connection) return;
        socket = undefined;
        clearTimeout(deadline);
        if (code === 4003) {
          notify(undefined);
          client.removeQueries({ predicate: ({ queryKey }) => queryKey[1] === workspaceId });
          void client.invalidateQueries({ queryKey: ['workspaces'] });
        }
        retry();
      };
    }
    function offline() {
      clearTimeout(reconnect);
      socket?.close();
      setState('Offline');
    }
    connect();
    window.addEventListener('online', connect);
    window.addEventListener('offline', offline);
    return () => {
      stopped = true;
      window.removeEventListener('online', connect);
      window.removeEventListener('offline', offline);
      clearTimeout(reconnect);
      clearTimeout(deadline);
      clearTimeout(dismiss);
      clearTimeout(batch);
      socket?.close();
    };
  }, [client, workspaceId]);

  return (
    <>
      <span className="live-state" role="status" data-state={state}>
        <span className="sr-only">Live updates: </span>
        {state}
      </span>
      <div aria-live="polite">
        {notice && (
          <div className="live-toast">
            <Icon name={notice.failed ? 'alert' : 'inbox'} />
            <Link href={'/events/' + notice.eventId} onClick={() => notify(undefined)}>
              {notice.failed ? 'Delivery failed' : 'New event received'}{' '}
              <span className="accent">View event →</span>
            </Link>
            <button aria-label="Dismiss event notification" onClick={() => notify(undefined)}>
              ×
            </button>
          </div>
        )}
      </div>
    </>
  );
}
