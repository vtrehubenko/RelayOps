'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EndpointSummary, DestinationSummary } from '@relayops/shared';
import { useWorkspace } from './app-shell';
import { EndpointForm, DestinationForm } from './endpoint-forms';
import { api } from '../lib/api';

function ConfigurationNotice() {
  return (
    <p className="mt-5 rounded-lg border border-indigo-400/20 bg-indigo-400/5 p-4 text-sm text-indigo-200">
      GitHub and Stripe endpoints verify provider signatures. Generic endpoints optionally verify
      X-Hub-Signature-256. Events are stored for inspection. When delivery is enabled, new events
      are forwarded to active destinations by the delivery worker.
    </p>
  );
}

export function EndpointList() {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return (
    <WorkspaceEndpoints key={active.id} workspaceId={active.id} owner={active.role === 'OWNER'} />
  );
}
function WorkspaceEndpoints({ workspaceId, owner }: { workspaceId: string; owner: boolean }) {
  const [search, setSearch] = useState('');
  const router = useRouter();
  const query = useQuery({
    queryKey: ['endpoints', workspaceId],
    queryFn: () => api<EndpointSummary[]>(`/workspaces/${workspaceId}/endpoints`),
    retry: false,
  });
  return (
    <>
      <span className="eyebrow">INCOMING SOURCES</span>
      <h1>Webhook endpoints</h1>
      <p className="muted mt-3">
        Give each integration a stable address and configure where its events will go.
      </p>
      <label className="mt-6">
        Search endpoints
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name or ingestion URL"
        />
      </label>
      {query.isPending ? (
        <p role="status" className="mt-8 muted">
          Loading endpoints…
        </p>
      ) : query.isError ? (
        <div role="alert" className="error-box mt-8">
          {query.error.message}
          <button className="button secondary ml-4" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : query.data.length === 0 ? (
        <section className="empty-state">
          <h2>No endpoints yet</h2>
          <p className="muted mt-3">
            {owner
              ? 'Create your first incoming source below.'
              : 'Ask a workspace owner to create an endpoint.'}
          </p>
        </section>
      ) : (
        <div className="mt-8 grid gap-4">
          {!query.data.some((e) => matches(e, search)) && <p>No matching endpoints.</p>}
          {query.data
            .filter((e) => matches(e, search))
            .map((endpoint) => (
              <Link
                key={endpoint.id}
                href={`/endpoints/${endpoint.id}`}
                className="panel block hover:border-indigo-400/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2>{endpoint.name}</h2>
                  <span className="badge">
                    {endpoint.isActive ? 'ACTIVE CONFIGURATION' : 'INACTIVE'}
                  </span>
                </div>
                <p className="mt-3 break-all font-mono text-xs muted">{endpoint.ingestionUrl}</p>
                <p className="mt-3 text-xs text-indigo-300">Manage endpoint and destinations →</p>
              </Link>
            ))}
        </div>
      )}
      {owner && (
        <section className="panel mt-8">
          <h2>Create endpoint</h2>
          <EndpointForm
            workspaceId={workspaceId}
            onCreated={(endpoint) => router.push(`/endpoints/${endpoint.id}`)}
          />
        </section>
      )}
    </>
  );
}

function matches(e: EndpointSummary, term: string) {
  return (e.name + ' ' + e.ingestionUrl).toLowerCase().includes(term.trim().toLowerCase());
}
export function EndpointDetails({ endpointId }: { endpointId: string }) {
  const { active } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return (
    <WorkspaceEndpoint
      key={`${active.id}:${endpointId}`}
      workspaceId={active.id}
      endpointId={endpointId}
      owner={active.role === 'OWNER'}
    />
  );
}
function WorkspaceEndpoint({
  workspaceId,
  endpointId,
  owner,
}: {
  workspaceId: string;
  endpointId: string;
  owner: boolean;
}) {
  const client = useQueryClient();
  const [copyStatus, setCopyStatus] = useState('');
  const path = `/workspaces/${workspaceId}/endpoints/${endpointId}`;
  const query = useQuery({
    queryKey: ['endpoints', workspaceId, endpointId],
    queryFn: () => api<EndpointSummary>(path),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (input: { isActive: boolean } | { signingSecret: null }) =>
      api<EndpointSummary>(path, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['endpoints', workspaceId] }),
  });
  if (query.isPending) return <p role="status">Loading endpoint…</p>;
  if (query.isError)
    return (
      <div role="alert" className="error-box">
        <p>{query.error.message}</p>
        <Link className="button secondary mt-4" href="/endpoints">
          Back to endpoints
        </Link>
        <button className="button secondary ml-3" onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  const endpoint = query.data;
  return (
    <>
      <Link href="/endpoints" className="text-sm text-indigo-300">
        ← All endpoints
      </Link>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <h1>{endpoint.name}</h1>
        <span className="badge">{endpoint.isActive ? 'ACTIVE CONFIGURATION' : 'INACTIVE'}</span>
      </div>
      <ConfigurationNotice />
      <section className="panel mt-8">
        <h2>Ingestion URL</h2>
        <p className="muted text-sm mt-2">
          This address stays the same when you rename or deactivate the endpoint.
        </p>
        <code className="mt-5 block break-all rounded-lg bg-slate-950 p-4 text-sm text-indigo-200">
          {endpoint.ingestionUrl}
        </code>
        <button
          className="button secondary mt-4"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(endpoint.ingestionUrl);
              setCopyStatus('URL copied.');
            } catch {
              setCopyStatus('Copy unavailable. Select the URL above to copy it.');
            }
          }}
        >
          Copy URL
        </button>
        <p role="status" className="mt-2 text-sm muted">
          {copyStatus}
        </p>
      </section>
      <section className="panel mt-8">
        <h2>Endpoint settings</h2>
        <p className="muted text-sm mt-3">Provider · {endpoint.provider}</p>
        <p className="muted text-sm mt-3">
          Signing secret: {endpoint.hasSigningSecret ? 'Configured (hidden)' : 'Not configured'}
        </p>
        {owner ? (
          <>
            <EndpointForm workspaceId={workspaceId} endpoint={endpoint} />
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                className="button secondary"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate({ isActive: !endpoint.isActive })}
              >
                {endpoint.isActive ? 'Deactivate endpoint' : 'Activate endpoint'}
              </button>
              {endpoint.hasSigningSecret && endpoint.provider === 'GENERIC' && (
                <button
                  className="button secondary"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate({ signingSecret: null })}
                >
                  Remove signing secret
                </button>
              )}
            </div>
            {mutation.isError && (
              <p role="alert" className="error-box mt-4">
                {mutation.error.message}
              </p>
            )}
          </>
        ) : (
          <p className="mt-4 muted text-sm">Only workspace owners may change configuration.</p>
        )}
      </section>
      <Destinations workspaceId={workspaceId} endpointId={endpointId} owner={owner} />
    </>
  );
}
function Destinations({
  workspaceId,
  endpointId,
  owner,
}: {
  workspaceId: string;
  endpointId: string;
  owner: boolean;
}) {
  const query = useQuery({
    queryKey: ['destinations', workspaceId, endpointId],
    queryFn: () =>
      api<DestinationSummary[]>(`/workspaces/${workspaceId}/endpoints/${endpointId}/destinations`),
    retry: false,
  });
  return (
    <section className="mt-10">
      <h2>Destinations</h2>
      <p className="mt-3 muted text-sm">
        New events use the active targets below when forwarding is enabled.
      </p>
      {query.isPending ? (
        <p role="status" className="mt-5">
          Loading destinations…
        </p>
      ) : query.isError ? (
        <div role="alert" className="error-box mt-5">
          {query.error.message}
          <button className="button secondary ml-3" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : query.data.length === 0 ? (
        <p className="muted mt-5">No destinations configured.</p>
      ) : (
        query.data.map((destination) => (
          <DestinationCard key={destination.id} destination={destination} owner={owner} />
        ))
      )}
      {owner && (
        <div className="panel mt-6">
          <h2>Add destination</h2>
          <DestinationForm workspaceId={workspaceId} endpointId={endpointId} />
        </div>
      )}
    </section>
  );
}
function DestinationCard({
  destination,
  owner,
}: {
  destination: DestinationSummary;
  owner: boolean;
}) {
  useEffect(() => {
    const id = 'target-' + destination.id;
    if (window.location.hash === '#' + id) document.getElementById(id)?.scrollIntoView();
  }, [destination.id]);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      api<DestinationSummary>(
        `/workspaces/${destination.workspaceId}/endpoints/${destination.endpointId}/destinations/${destination.id}`,
        { method: 'PATCH', body: JSON.stringify({ isActive: !destination.isActive }) },
      ),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: ['destinations', destination.workspaceId, destination.endpointId],
      }),
  });
  return (
    <article className="panel mt-5" id={'target-' + destination.id}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{destination.name}</h3>
        <span className="badge">{destination.isActive ? 'ACTIVE CONFIGURATION' : 'INACTIVE'}</span>
      </div>
      <p className="mt-3 break-all font-mono text-xs muted">{destination.url}</p>
      {owner && (
        <>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-indigo-300">Edit destination</summary>
            <DestinationForm
              workspaceId={destination.workspaceId}
              endpointId={destination.endpointId}
              destination={destination}
            />
          </details>
          <button
            className="button secondary mt-4"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {destination.isActive ? 'Deactivate destination' : 'Activate destination'}
          </button>
        </>
      )}
      {mutation.isError && (
        <p role="alert" className="error-box mt-4">
          {mutation.error.message}
        </p>
      )}
    </article>
  );
}
