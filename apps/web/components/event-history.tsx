'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { EndpointSummary, EventPage, EventDetails } from '@relayops/shared';
import { api } from '../lib/api';
import { useWorkspace } from './app-shell';
import { DeliveryHistory } from './delivery-history';

export function EventHistory() {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return <WorkspaceHistory key={active.id} workspaceId={active.id} />;
}
function WorkspaceHistory({ workspaceId }: { workspaceId: string }) {
  const [endpointId, setEndpointId] = useState('');
  const [failedOnly, setFailedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState('desc');
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const endpoints = useQuery({
    queryKey: ['endpoints', workspaceId],
    queryFn: () => api<EndpointSummary[]>(`/workspaces/${workspaceId}/endpoints`),
    retry: false,
  });
  const query = useQuery({
    queryKey: ['events', workspaceId, endpointId, failedOnly, search, order, cursor ?? 'first'],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ limit: '25' });
      if (endpointId) params.set('endpointId', endpointId);
      if (failedOnly) params.set('failedOnly', 'true');
      if (search) params.set('search', search);
      if (order === 'asc') params.set('order', order);
      if (cursor) params.set('cursor', cursor);
      return api<EventPage>(`/workspaces/${workspaceId}/events?${params}`);
    },
  });
  return (
    <>
      <span className="eyebrow">INCOMING ACTIVITY</span>
      <h1>Event history</h1>
      <p className="mt-3 muted">
        Durably received webhooks for this workspace. Open an event to inspect its deliveries.
      </p>
      <form
        className="filters"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setCursors([]);
          setSearch(String(new FormData(e.currentTarget).get('search')).trim());
        }}
      >
        <label>
          Search
          <input
            type="search"
            name="search"
            maxLength={80}
            placeholder="Endpoint name or event ID"
            onChange={(e) => {
              if (!e.target.value) {
                setCursors([]);
                setSearch('');
              }
            }}
          />
        </label>
        <div className="min-w-0 flex-1">
          <label htmlFor="event-endpoint">Endpoint</label>
          <select
            id="event-endpoint"
            className="mt-2"
            value={endpointId}
            disabled={endpoints.isPending || endpoints.isError}
            onChange={(event) => {
              setEndpointId(event.target.value);
              setCursors([]);
            }}
          >
            <option value="">All endpoints</option>
            {endpoints.data?.map((endpoint) => (
              <option key={endpoint.id} value={endpoint.id}>
                {endpoint.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="event-result">Delivery outcome</label>
          <select
            id="event-result"
            className="mt-2"
            value={failedOnly ? 'failed' : 'all'}
            onChange={(event) => {
              setFailedOnly(event.target.value === 'failed');
              setCursors([]);
            }}
          >
            <option value="all">All events</option>
            <option value="failed">Failed or dead-lettered</option>
          </select>
        </div>
        <label>
          Order
          <select
            value={order}
            onChange={(e) => {
              setOrder(e.target.value);
              setCursors([]);
            }}
          >
            <option value="desc">Newest first</option>
            <option value="asc">Oldest first</option>
          </select>
        </label>
        <button className="button primary">Search</button>
        <button
          type="button"
          className="button secondary"
          disabled={query.isFetching}
          onClick={() => {
            if (cursors.length) setCursors([]);
            else void query.refetch();
          }}
        >
          Refresh
        </button>
      </form>
      {endpoints.isError && (
        <div role="alert" className="error-box mt-4">
          Unable to load endpoint filters.{' '}
          <button className="underline" onClick={() => void endpoints.refetch()}>
            Retry filters
          </button>
        </div>
      )}
      {query.isPending ? (
        <p role="status" className="mt-8 muted">
          Loading events…
        </p>
      ) : query.isError ? (
        <div role="alert" className="error-box mt-8">
          <p>{query.error.message}</p>
          <button className="button secondary mt-3" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {query.data.items.length === 0 && search ? (
            <p className="empty-state">No events match this search.</p>
          ) : query.data.items.length === 0 && failedOnly ? (
            <section className="empty-state">
              <h2>No failed deliveries match these filters</h2>
            </section>
          ) : query.data.items.length === 0 ? (
            <section className="empty-state">
              <h2>No events received</h2>
              <p className="muted mt-3">
                Send a POST request to an active endpoint&apos;s ingestion URL to see it here.
              </p>
              <Link className="button secondary mt-5" href="/endpoints">
                View endpoints →
              </Link>
            </section>
          ) : (
            <div className="mt-8 grid gap-3">
              {query.data.items.map((event) => (
                <Link
                  className="panel block hover:border-indigo-400/50"
                  href={`/events/${event.id}`}
                  key={event.id}
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <h2>{event.endpointName}</h2>
                    <span className="badge">{failedOnly ? 'DELIVERY FAILED' : 'RECEIVED'}</span>
                  </div>
                  <p className="mt-3 text-xs muted">
                    <time dateTime={event.receivedAt}>
                      {new Date(event.receivedAt).toLocaleString()}
                    </time>{' '}
                    · {event.bodySize.toLocaleString()} bytes · {event.contentType}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="badge">
                      {event.signatureVerified ? 'SIGNATURE VERIFIED' : 'UNSIGNED'}
                    </span>
                    <span className="badge">{event.bodyFormat}</span>
                  </div>
                  <p className="mt-3 break-all font-mono text-xs muted">{event.id}</p>
                </Link>
              ))}
            </div>
          )}
          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              className="button secondary"
              disabled={!cursors.length || query.isFetching}
              onClick={() => setCursors((values) => values.slice(0, -1))}
            >
              Previous
            </button>
            <span className="text-xs muted">Page {cursors.length + 1}</span>
            <button
              className="button secondary"
              disabled={!query.data.nextCursor || query.isFetching}
              onClick={() => {
                if (query.data.nextCursor)
                  setCursors((values) => [...values, query.data.nextCursor!]);
              }}
            >
              Next
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function EventDetail({ eventId }: { eventId: string }) {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return (
    <WorkspaceEvent
      key={`${active.id}:${eventId}`}
      workspaceId={active.id}
      eventId={eventId}
      owner={active.role === 'OWNER'}
    />
  );
}
function WorkspaceEvent({
  workspaceId,
  eventId,
  owner,
}: {
  workspaceId: string;
  eventId: string;
  owner: boolean;
}) {
  const query = useQuery({
    queryKey: ['event', workspaceId, eventId],
    queryFn: () => api<EventDetails>(`/workspaces/${workspaceId}/events/${eventId}`),
    retry: false,
  });
  if (query.isPending) return <p role="status">Loading event…</p>;
  if (query.isError)
    return (
      <div role="alert" className="error-box">
        <p>{query.error.message}</p>
        <Link href="/events" className="button secondary mt-4">
          Back to events
        </Link>
        <button className="button secondary ml-3" onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  const event = query.data;
  return (
    <>
      <Link href="/events" className="text-sm text-indigo-300">
        ← Event history
      </Link>
      <h1 className="mt-5">Event details</h1>
      <p className="mt-3 break-all font-mono text-xs muted">{event.id}</p>
      <section className="panel mt-8">
        <div className="flex flex-wrap justify-between gap-3">
          <h2>{event.endpointName}</h2>
          <span className="badge">RECEIVED</span>
        </div>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="muted">Received</dt>
            <dd className="mt-1">{new Date(event.receivedAt).toLocaleString()}</dd>
          </div>
          <div>
            <dt className="muted">Content type</dt>
            <dd className="mt-1 break-all">{event.contentType}</dd>
          </div>
          <div>
            <dt className="muted">Payload size</dt>
            <dd className="mt-1">{event.bodySize.toLocaleString()} bytes</dd>
          </div>
          <div>
            <dt className="muted">Signature</dt>
            <dd className="mt-1">
              {event.signatureVerified ? 'Verified' : 'Not configured — unsigned'}
            </dd>
          </div>
          <div>
            <dt className="muted">Idempotency</dt>
            <dd className="mt-1">
              {event.hasIdempotencyKey ? 'Sender key recorded as a hash' : 'No sender key'}
            </dd>
          </div>
        </dl>
        <Link
          href={`/endpoints/${event.endpointId}`}
          className="mt-5 inline-block text-sm text-indigo-300"
        >
          View endpoint →
        </Link>
      </section>
      <DeliveryHistory
        workspaceId={workspaceId}
        eventId={eventId}
        owner={owner && !event.payloadPurgedAt}
      />
      {event.payloadPurgedAt ? (
        <section className="panel mt-6">
          <h2>Payload expired</h2>
          <p className="muted mt-2">
            The retention policy removed the payload and captured headers on{' '}
            {new Date(event.payloadPurgedAt).toLocaleDateString()}. Replay is unavailable.
          </p>
        </section>
      ) : (
        <>
          <section className="panel mt-6">
            <h2>{event.bodyText === null ? 'Payload (base64)' : 'Original payload'}</h2>
            <p className="mt-2 text-xs muted">
              {event.bodyText === null
                ? 'Binary bytes are represented as base64.'
                : 'Original UTF-8 text, displayed without executing embedded markup.'}
            </p>
            <pre
              className="mt-5 max-h-[32rem] overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-4 text-xs leading-relaxed"
              data-testid="event-payload"
            >
              {event.bodyText ?? event.bodyBase64}
            </pre>
            <p className="mt-4 break-all font-mono text-[10px] muted">
              SHA-256: {event.bodySha256}
            </p>
          </section>
          <section className="panel mt-6">
            <h2>Captured headers</h2>
            <p className="mt-2 text-xs muted">
              Sensitive and unrecognized header values are redacted. Payloads may still contain
              sensitive data.
            </p>
            <pre className="mt-5 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-4 text-xs">
              {JSON.stringify(event.headers, null, 2)}
            </pre>
          </section>
        </>
      )}
    </>
  );
}
