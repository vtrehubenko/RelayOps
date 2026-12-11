'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../lib/health';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export function ConnectionStatus() {
  const query = useQuery({
    queryKey: ['health', apiUrl],
    queryFn: ({ signal }) => fetchHealth(apiUrl, signal),
    refetchInterval: 15000,
    retry: 1,
  });
  const status = query.isPending
    ? 'Connecting…'
    : query.isError
      ? 'API unavailable'
      : 'API connected';
  return (
    <section
      className="mt-12 rounded-2xl border border-slate-800 bg-slate-900/60 p-7"
      aria-labelledby="status-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="status-title" className="text-lg font-semibold">
          Backend connection
        </h2>
        <span
          role="status"
          aria-live="polite"
          className={query.isError ? 'text-amber-300' : 'text-emerald-300'}
        >
          {status}
        </span>
      </div>
      <p className="mt-4 text-sm text-slate-400">
        {query.isError
          ? 'Check that the API is running and the public API URL is correct.'
          : 'The API connection is checked automatically every 15 seconds.'}
      </p>
      {query.data && !query.isError && (
        <p className="mt-3 text-xs text-slate-500">Last response: {query.data.timestamp}</p>
      )}
      <button
        type="button"
        onClick={() => void query.refetch()}
        disabled={query.isFetching}
        className="mt-6 rounded-lg border border-slate-600 px-4 py-2 text-sm hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-300 disabled:opacity-50"
      >
        {query.isFetching ? 'Checking…' : 'Check again'}
      </button>
    </section>
  );
}
