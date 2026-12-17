'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeliveryDetails, DeliveryPage, DeliverySummary } from '@relayops/shared';
import { api } from '../lib/api';

interface HistoryProps {
  workspaceId: string;
  eventId: string;
  owner?: boolean;
}
export function DeliveryHistory({ workspaceId, eventId, owner }: HistoryProps) {
  return (
    <DeliveryList
      key={`${workspaceId}:${eventId}`}
      workspaceId={workspaceId}
      eventId={eventId}
      owner={owner}
    />
  );
}

function DeliveryList({ workspaceId, eventId, owner }: HistoryProps) {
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
                  <p className="mt-2 text-xs muted">
                    Attempts this run: {delivery.cycleAttempts} of {delivery.maxAttempts} · Total:{' '}
                    {delivery.attemptCount}
                  </p>
                  {delivery.nextAttemptAt && (
                    <p className="mt-2 text-sm text-amber-300">
                      Next retry:{' '}
                      <time dateTime={delivery.nextAttemptAt}>
                        {new Date(delivery.nextAttemptAt).toLocaleString()}
                      </time>
                    </p>
                  )}
                  {delivery.status === 'DEAD_LETTERED' && (
                    <p className="mt-2 text-sm text-amber-300">
                      Automatic retries stopped. Review the attempts before replaying.
                    </p>
                  )}
                  {owner && (
                    <DeliveryAction
                      key={delivery.id + delivery.status + delivery.attemptCount}
                      workspaceId={workspaceId}
                      delivery={delivery}
                    />
                  )}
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

export function DeliveryAction({
  workspaceId,
  delivery,
}: {
  workspaceId: string;
  delivery: DeliverySummary;
}) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const replay = ['FAILED', 'DEAD_LETTERED'].includes(delivery.status);
  const action = replay ? 'replay' : 'cancel';
  const mutation = useMutation({
    mutationFn: () =>
      api<void>(`/workspaces/${workspaceId}/deliveries/${delivery.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ attemptCount: delivery.attemptCount }),
      }),
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['deliveries', workspaceId, delivery.eventId] }),
        client.invalidateQueries({ queryKey: ['delivery', workspaceId, delivery.id] }),
        client.invalidateQueries({ queryKey: ['events', workspaceId] }),
        client.invalidateQueries({ queryKey: ['dashboard', workspaceId] }),
        client.invalidateQueries({ queryKey: ['activity', workspaceId] }),
      ]);
    },
  });
  if (!replay && !['PENDING', 'RETRY_SCHEDULED'].includes(delivery.status)) return null;
  if (replay && delivery.payloadPurgedAt)
    return <p className="mt-3 muted">Payload expired. Replay is unavailable.</p>;
  return (
    <div className="mt-3">
      {confirming && (
        <p className="mb-2 text-sm">
          {replay
            ? 'Resend the original payload to the URL above with the same idempotency key? The receiver may already have processed it.'
            : 'Stop this delivery permanently? Cancelled deliveries cannot be replayed.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className="button secondary"
          disabled={mutation.isPending || mutation.isSuccess}
          onClick={() => (confirming ? mutation.mutate() : setConfirming(true))}
        >
          {mutation.isPending
            ? 'Updating…'
            : confirming
              ? `Confirm ${action}`
              : replay
                ? 'Replay delivery'
                : 'Cancel delivery'}
        </button>
        {confirming && (
          <button
            className="text-sm muted"
            disabled={mutation.isPending}
            onClick={() => {
              setConfirming(false);
              mutation.reset();
            }}
          >
            Go back
          </button>
        )}
      </div>
      {mutation.isError && (
        <p className="error-box mt-2" role="alert">
          {mutation.error.message}
        </p>
      )}
    </div>
  );
}

export function AttemptHistory({
  workspaceId,
  deliveryId,
}: {
  workspaceId: string;
  deliveryId: string;
}) {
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
            <p className="mt-3 muted">
              {query.data.status === 'CANCELLED'
                ? 'Cancelled before the first attempt.'
                : 'Waiting for the delivery worker. No attempts yet.'}
            </p>
          )}
          {query.data.attemptsTruncated && (
            <p className="mt-3 muted">Showing the latest 100 attempts.</p>
          )}
          <ol className="mt-3 grid gap-3">
            {query.data.attempts.map((attempt) => (
              <li key={attempt.id} className="rounded-lg bg-slate-950 p-3 text-xs">
                <p className="font-medium">
                  Attempt {attempt.number} · {attempt.manual && 'Manual replay · '}
                  {attempt.finishedAt ? 'Finished' : 'In progress'}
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
                {attempt.retryable === true && <p className="mt-2 muted">Retryable failure.</p>}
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
