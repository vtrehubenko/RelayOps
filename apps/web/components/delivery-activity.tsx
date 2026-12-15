'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { DeliveryActivity, DeliverySummary } from '@relayops/shared';
import { api } from '../lib/api';
import { useWorkspace } from './app-shell';
import { AttemptHistory, DeliveryAction } from './delivery-history';

export function DeliveryRows({
  workspaceId,
  rows,
  owner = false,
}: {
  workspaceId: string;
  rows: DeliverySummary[];
  owner?: boolean;
}) {
  const [expanded, setExpanded] = useState<string>();
  return (
    <div className="activity">
      {rows.map((row) => (
        <article key={row.id}>
          <button
            className="delivery-row"
            aria-expanded={expanded === row.id}
            onClick={() => setExpanded(row.id === expanded ? undefined : row.id)}
          >
            <span>
              <b>{row.destinationName}</b>
              <small>{new Date(row.createdAt).toLocaleString()}</small>
            </span>
            <span className="badge" data-status={row.status}>
              {row.status.replaceAll('_', ' ')}
            </span>
            <span className="muted">
              {row.attemptCount} {row.attemptCount === 1 ? 'attempt' : 'attempts'}
            </span>
            <span className="accent">{row.id === expanded ? 'Hide ↑' : 'Inspect ↓'}</span>
          </button>
          {row.id === expanded && (
            <div className="pb-5 text-sm">
              <Link href={'/events/' + row.eventId} className="accent break-all">
                Open event {row.eventId} →
              </Link>
              <p className="break-all mt-3 muted">{row.url}</p>
              {row.nextAttemptAt && (
                <p>Next retry: {new Date(row.nextAttemptAt).toLocaleString()}</p>
              )}
              {owner && (
                <DeliveryAction
                  key={row.status + row.attemptCount}
                  workspaceId={workspaceId}
                  delivery={row}
                />
              )}
              <AttemptHistory workspaceId={workspaceId} deliveryId={row.id} />
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

export function ActivityPage({ initialFilter = '' }: { initialFilter?: string }) {
  const { active } = useWorkspace();
  if (!active) return null;
  return (
    <Activity
      key={active.id + initialFilter}
      workspaceId={active.id}
      owner={active.role === 'OWNER'}
      initialFilter={initialFilter}
    />
  );
}

function Activity({
  workspaceId,
  owner,
  initialFilter,
}: {
  workspaceId: string;
  owner: boolean;
  initialFilter: string;
}) {
  const [filter, setFilter] = useState(initialFilter);
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState('desc');
  const [pages, setPages] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const result = useQuery({
    queryKey: ['activity', workspaceId, filter, search, order, cursor ?? 'first'],
    retry: false,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ order, limit: '20' });
      if (filter) params.set('filter', filter);
      if (search) params.set('search', search);
      if (cursor) params.set('cursor', cursor);
      return api<DeliveryActivity>('/workspaces/' + workspaceId + '/deliveries?' + params, {
        signal,
      });
    },
  });
  const failed = initialFilter === 'failed';
  return (
    <>
      <span className="eyebrow">Outbound activity</span>
      <h1>{failed ? 'Failed deliveries' : 'Deliveries'}</h1>
      <p className="muted mt-2">
        {failed
          ? 'Inspect permanent failures and deliveries that ran out of retries.'
          : 'Open a delivery to inspect its individual attempts.'}
      </p>
      <form
        className="filters"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setPages([]);
          setSearch(String(new FormData(e.currentTarget).get('search')).trim());
        }}
      >
        <label>
          Search
          <input
            type="search"
            name="search"
            placeholder="Destination, delivery or event ID"
            maxLength={80}
            onChange={(e) => {
              if (!e.target.value) {
                setSearch('');
                setPages([]);
              }
            }}
          />
        </label>
        {!failed && (
          <label>
            Status
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPages([]);
              }}
            >
              <option value="">All statuses</option>
              <option value="successful">Successful</option>
              <option value="pending">Pending jobs</option>
              <option value="failed">Failed</option>
            </select>
          </label>
        )}
        <label>
          Order
          <select
            value={order}
            onChange={(e) => {
              setOrder(e.target.value);
              setPages([]);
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
          onClick={() => {
            if (cursor) setPages([]);
            else void result.refetch();
          }}
        >
          Refresh
        </button>
      </form>
      {result.isPending ? (
        <p role="status">Loading deliveries…</p>
      ) : result.isError ? (
        <p role="alert" className="error-box">
          {result.error.message} Refresh to try again.
        </p>
      ) : (
        <>
          {result.data.items.length ? (
            <section className="panel">
              <DeliveryRows rows={result.data.items} owner={owner} workspaceId={workspaceId} />
            </section>
          ) : (
            <p className="empty-state">No matching deliveries.</p>
          )}
          <div className="section-title mt-5">
            <button
              className="button secondary"
              disabled={!cursor || result.isFetching}
              onClick={() => setPages((p) => p.slice(0, -1))}
            >
              Previous
            </button>
            <span className="muted text-sm">Page {pages.length + 1}</span>
            <button
              className="button secondary"
              disabled={!result.data.nextCursor || result.isFetching}
              onClick={() => setPages((p) => [...p, result.data.nextCursor!])}
            >
              Next
            </button>
          </div>
        </>
      )}
    </>
  );
}
