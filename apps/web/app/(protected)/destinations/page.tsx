'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DestinationSummary, EndpointSummary } from '@relayops/shared';
import { useWorkspace } from '../../../components/app-shell';
import { api } from '../../../lib/api';
export default function Destinations() {
  const { active } = useWorkspace();
  return active ? <Directory key={active.id} workspaceId={active.id} /> : null;
}
function Directory({ workspaceId }: { workspaceId: string }) {
  const base = '/workspaces/' + workspaceId;
  const [search, setSearch] = useState('');
  const targets = useQuery({
    queryKey: ['destinations', workspaceId, 'directory'],
    queryFn: () => api<DestinationSummary[]>(base + '/destinations'),
    retry: false,
  });
  const endpoints = useQuery({
    queryKey: ['endpoints', workspaceId],
    queryFn: () => api<EndpointSummary[]>(base + '/endpoints'),
    retry: false,
  });
  const sources = new Map(endpoints.data?.map((e) => [e.id, e.name]));
  const rows = targets.data?.filter((d) =>
    [d.name, d.url, sources.get(d.endpointId)]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <div className="page-heading">
        <h1>Destinations</h1>
        <Link className="button primary" href="/endpoints">
          Configure endpoints →
        </Link>
      </div>
      <label>
        Search destinations
        <input
          type="search"
          placeholder="Name, URL or endpoint"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {targets.isError || endpoints.isError ? (
        <div role="alert" className="error-box mt-5">
          Could not load destinations.{' '}
          <button
            className="underline"
            onClick={() => {
              void targets.refetch();
              void endpoints.refetch();
            }}
          >
            Try again
          </button>
        </div>
      ) : !rows || endpoints.isPending ? (
        <p role="status">Loading destinations…</p>
      ) : !rows.length ? (
        <p className="empty-state">
          {search
            ? 'No matching destinations.'
            : 'Open an endpoint to connect your first destination.'}
        </p>
      ) : (
        <div className="panel mt-5">
          {rows.map((d) => (
            <Link
              className="directory-row"
              key={d.id}
              href={'/endpoints/' + d.endpointId + '#target-' + d.id}
            >
              <div className="min-w-0">
                <h2>{d.name}</h2>
                <p className="muted mt-2 break-all text-sm">{d.url}</p>
                <p className="accent text-xs mt-2">{sources.get(d.endpointId)} →</p>
              </div>
              <span className="badge">{d.isActive ? 'Active' : 'Inactive'}</span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
