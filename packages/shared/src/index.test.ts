import { describe, expect, it } from 'vitest';
import { isHealthResponse } from './index';

describe('health contract', () => {
  it('accepts a valid API response', () => {
    expect(
      isHealthResponse({
        status: 'ok',
        service: 'relayops-api',
        timestamp: new Date().toISOString(),
      }),
    ).toBe(true);
  });
  it.each([null, {}, { status: 'ok' }, { status: 'ok', service: 'other', timestamp: 'invalid' }])(
    'rejects malformed responses: %j',
    (value) => {
      expect(isHealthResponse(value)).toBe(false);
    },
  );
});
