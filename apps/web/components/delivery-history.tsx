'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DeliveryDetails, DeliveryPage } from '@relayops/shared';
import { api } from '../lib/api';

export function DeliveryHistory({
  workspaceId,
  eventId,
}: {
  workspaceId: string;
  eventId: string;
}) {
  return (
    <DeliveryList key={`${workspaceId}:${eventId}`} workspaceId={workspaceId} eventId={eventId} />
  );
}

function DeliveryList({ workspaceId, eventId }: { workspaceId: string; eventId: string }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const cursor = cursors.at(-1);
  const query = useQuery({
    queryKey: ['deliveries', workspaceId, eventId, cursor ?? 'first'],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '25' });
      if (cursor) params.set('cursor', cursor);
      return api<DeliveryPage>(`/workspaces/${workspaceId}/events/${eventId}/deliveries?${params}`);
    },
    retry: false,
  });
  return (
    <section className="panel mt-6" aria-label="Event deliveries">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Deliveries</h2>
        <button
          className="button secondary"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh deliveries
        </button>
      </div>
      {query.isPending ? (
        <p role="status" className="mt-4 muted">
          Loading deliveries…
        </p>
      ) : query.isError ? (
        <p role="alert" className="error-box mt-4">
          {query.error.message}
        </p>
      ) : (
        <>
          {query.data.items.length === 0 ? (
            <p className="mt-4 muted">
              {!query.data.deliveryEnabled
                ? 'Delivery was disabled when this event was received. It will not be sent automatically.'
                : 'No active destinations were configured when this event was received.'}
            </p>
          ) : (
            <div className="mt-5 grid gap-3">
              {query.data.items.map((delivery) => (
                <div key={delivery.id} className="rounded-lg border border-slate-700 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-medium">{delivery.destinationName}</h3>
                    <span className="badge">{delivery.status.replaceAll('_', ' ')}</span>
                  </div>
                  <p className="mt-2 break-all text-xs muted">{delivery.url}</p>
                  <p className="mt-2 text-xs muted">{delivery.attemptCount} attempt(s)</p>
                  <button
                    className="mt-3 text-sm text-indigo-300"
                    aria-expanded={selected === delivery.id}
                    onClick={() => setSelected(selected === delivery.id ? null : delivery.id)}
                  >
                    {selected === delivery.id
                      ? 'Hide attempts'
                      : `View attempts for ${delivery.destinationName}`}
                  </button>
                  {selected === delivery.id && (
                    <AttemptHistory workspaceId={workspaceId} deliveryId={delivery.id} />
                  )}
                </div>
              ))}
            </div>
          )}
          {(cursors.length > 0 || query.data.nextCursor) && (
            <div className="mt-5 flex items-center justify-between gap-3">
              <button
                className="button secondary"
                disabled={!cursors.length || query.isFetching}
                onClick={() => {
                  setSelected(null);
                  setCursors((values) => values.slice(0, -1));
                }}
              >
                Previous deliveries
              </button>
              <span className="text-xs muted">Delivery page {cursors.length + 1}</span>
              <button
                className="button secondary"
                disabled={!query.data.nextCursor || query.isFetching}
                onClick={() => {
                  if (query.data.nextCursor) {
                    setSelected(null);
                    setCursors((values) => [...values, query.data.nextCursor!]);
                  }
                }}
              >
                Next deliveries
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function AttemptHistory({ workspaceId, deliveryId }: { workspaceId: string; deliveryId: string }) {
  const query = useQuery({
    queryKey: ['delivery', workspaceId, deliveryId],
    queryFn: () => api<DeliveryDetails>(`/workspaces/${workspaceId}/deliveries/${deliveryId}`),
    retry: false,
  });
  return (
    <div className="mt-4 border-t border-slate-700 pt-4">
      <button
        className="text-sm text-indigo-300"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        Refresh attempts
      </button>
      {query.isPending ? (
        <p role="status" className="mt-3 muted">
          Loading attempts…
        </p>
      ) : query.isError ? (
        <p role="alert" className="error-box mt-3">
          {query.error.message}
        </p>
      ) : (
        <>
          <p className="mt-3 text-xs muted">
            Current status: {query.data.status.replaceAll('_', ' ')}
          </p>
          {query.data.attempts.length === 0 && (
            <p className="mt-3 muted">Waiting for the delivery worker. No attempts yet.</p>
          )}
          {query.data.attemptsTruncated && (
            <p className="mt-3 muted">Showing the latest 100 attempts.</p>
          )}
          <ol className="mt-3 grid gap-3">
            {query.data.attempts.map((attempt) => (
              <li key={attempt.id} className="rounded-lg bg-slate-950 p-3 text-xs">
                <p className="font-medium">
                  Attempt {attempt.number} · {attempt.finishedAt ? 'Finished' : 'In progress'}
                </p>
                <time className="mt-2 block muted" dateTime={attempt.startedAt}>
                  {new Date(attempt.startedAt).toLocaleString()}
                </time>
                <p className="mt-2">
                  {attempt.statusCode === null ? 'No HTTP response' : `HTTP ${attempt.statusCode}`}{' '}
                  · {attempt.durationMs === null ? 'Duration pending' : `${attempt.durationMs} ms`}
                </p>
                {attempt.errorCode && (
                  <p className="mt-2">{attempt.errorCode.replaceAll('_', ' ')}</p>
                )}
                {attempt.retryable === true && (
                  <p className="mt-2 muted">
                    Potentially retryable failure. Automatic retries are not enabled.
                  </p>
                )}
                {attempt.errorCode && attempt.retryable === false && (
                  <p className="mt-2 muted">Non-retryable failure.</p>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
