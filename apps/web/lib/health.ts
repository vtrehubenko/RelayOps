import { isHealthResponse, type HealthResponse } from '@relayops/shared';

export async function fetchHealth(baseUrl: string, signal?: AbortSignal): Promise<HealthResponse> {
  const timeout = AbortSignal.timeout(5000);
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/health`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`API returned HTTP ${response.status}`);
  const data: unknown = await response.json();
  if (!isHealthResponse(data)) throw new Error('API returned an invalid health response');
  return data;
}
