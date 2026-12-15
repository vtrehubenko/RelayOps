'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  analyticsQuerySchema,
  type AnalyticsReport,
  type AnalyticsQuery,
  type EndpointSummary,
} from '@relayops/shared';
import { api } from '../../../lib/api';
import { useWorkspace } from '../../../components/app-shell';
import { Icon } from '../../../components/identity';
import { Report } from '../../../components/analytics/report';

function recent(days: number) {
  const end = new Date();
  const to = end.toISOString().slice(0, 10);
  end.setUTCDate(end.getUTCDate() - days + 1);
  return { from: end.toISOString().slice(0, 10), to };
}

export default function AnalyticsPage() {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return <WorkspaceReport key={active.id} workspaceId={active.id} />;
}

function WorkspaceReport({ workspaceId }: { workspaceId: string }) {
  const [filters, setFilters] = useState<AnalyticsQuery>(() => recent(30));
  const [draft, setDraft] = useState(filters);
  const base = '/workspaces/' + workspaceId;
  const endpoints = useQuery({
    queryKey: ['endpoints', workspaceId],
    queryFn: () => api<EndpointSummary[]>(base + '/endpoints'),
    retry: false,
  });
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.endpointId) params.set('endpointId', filters.endpointId);
  const query = params.toString();
  const report = useQuery({
    queryKey: ['analytics', workspaceId, query],
    queryFn: ({ signal }) => api<AnalyticsReport>(base + '/analytics?' + query, { signal }),
    retry: false,
  });
  const valid = analyticsQuerySchema.safeParse(draft);
  const changed =
    filters.from !== draft.from ||
    filters.to !== draft.to ||
    filters.endpointId !== draft.endpointId;
  const apply = () => {
    if (!valid.success) return;
    if (changed) setFilters(valid.data);
    else void report.refetch();
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Analytics</h1>
          <p className="muted text-sm mt-2">Event traffic and delivery performance · UTC</p>
        </div>
        <div className="flex gap-2 flex-wrap" role="group" aria-label="Recent days">
          {[7, 30, 90].map((days) => {
            const range = recent(days);
            const selected = range.from === draft.from && range.to === draft.to;
            return (
              <button
                key={days}
                className={'button ' + (selected ? 'primary' : 'secondary')}
                aria-pressed={selected}
                onClick={() => {
                  const next = { ...draft, ...range };
                  setDraft(next);
                  setFilters(next);
                }}
              >
                {days} days
              </button>
            );
          })}
        </div>
      </div>
      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <label>
          Endpoint
          <select
            value={draft.endpointId ?? ''}
            disabled={endpoints.isPending}
            onChange={(event) =>
              setDraft({ ...draft, endpointId: event.target.value || undefined })
            }
          >
            <option value="">All endpoints</option>
            {endpoints.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            required
            value={draft.from}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            required
            value={draft.to}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
          />
        </label>
        <button
          className="button secondary"
          disabled={!valid.success || (!changed && report.isFetching)}
        >
          {!changed && <Icon name="retry" size={16} />}
          {changed ? 'Apply filters' : report.isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </form>
      {endpoints.isError && (
        <p role="alert" className="error-box mb-4">
          Endpoint list unavailable.{' '}
          <button className="underline" onClick={() => void endpoints.refetch()}>
            Retry
          </button>
        </p>
      )}
      {!valid.success ? (
        <p className="error-box" role="alert">
          {valid.error.issues[0]?.message}
        </p>
      ) : changed ? (
        <p role="status" className="muted">
          Apply filters to update the report.
        </p>
      ) : report.isPending ? (
        <p role="status">Loading report…</p>
      ) : report.isError ? (
        <p role="alert" className="error-box">
          {report.error.message} Use Refresh to try again.
        </p>
      ) : (
        <Report key={query} data={report.data} filters={filters} />
      )}
    </>
  );
}
