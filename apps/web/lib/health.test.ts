import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchHealth } from './health';

afterEach(() => vi.unstubAllGlobals());
describe('health API client', () => {
  it('requests the health route and validates the response', async () => {
    const body = { status: 'ok', service: 'relayops-api', timestamp: new Date().toISOString() };
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchHealth('http://localhost:3001/')).resolves.toEqual(body);
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3001/health',
      expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }),
    );
  });
  it('rejects failed HTTP responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    await expect(fetchHealth('http://localhost:3001')).rejects.toThrow('HTTP 503');
  });
  it('rejects invalid contracts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
    await expect(fetchHealth('http://localhost:3001')).rejects.toThrow('invalid health response');
  });
  it('propagates network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(fetchHealth('http://localhost:3001')).rejects.toThrow('Failed to fetch');
  });
});
