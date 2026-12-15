'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../lib/health';
import { Icon } from './identity';

const apiUrl = '/api';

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
    <button
      type="button"
      className="flex items-center gap-2 text-sm muted"
      title="Check again"
      disabled={query.isFetching}
      onClick={() => void query.refetch()}
    >
      <span className="sr-only">Backend connection</span>
      <span role="status" className={query.isError ? 'text-amber-300' : 'text-emerald-300'}>
        {status}
      </span>
      <Icon name="retry" size={15} />
    </button>
  );
}
