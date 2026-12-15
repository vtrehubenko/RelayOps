import { outcome, retryAfterMs } from '../src/delivery/retry-policy';

const now = new Date('2026-12-15T10:00:00Z');
const transient = {
  retryable: true,
  errorCode: 'HTTP_ERROR',
  statusCode: 503,
  durationMs: 1,
} as const;
describe('delivery retry policy', () => {
  it('doubles the jitter window up to fifteen minutes', () => {
    for (const [attempt, ceiling] of [
      [1, 2000],
      [2, 4000],
      [3, 8000],
      [19, 900000],
    ] as const) {
      for (const random of [0, 0.5, 1]) {
        expect(outcome(transient, attempt, 20, now, random)).toEqual({
          status: 'RETRY_SCHEDULED',
          finishedAt: null,
          nextAttemptAt: new Date(now.getTime() + (ceiling * (1 + random)) / 2),
        });
      }
    }
  });
  it('treats delta seconds and HTTP dates as minimum waits', () => {
    expect(retryAfterMs(' 20 ', now.getTime())).toBe(20000);
    const delay = retryAfterMs('Tue, 15 Dec 2026 10:00:15 GMT', now.getTime());
    expect(delay).toBe(15000);
    expect(outcome({ ...transient, retryAfterMs: delay }, 1, 2, now)).toMatchObject({
      nextAttemptAt: new Date(now.getTime() + 15000),
    });
    for (const invalid of ['-1', '1.5', 'garbage', 'Tue, 15 Dec 2026 09:00:00 GMT', undefined])
      expect(retryAfterMs(invalid, now.getTime())).toBe(0);
  });
  it('stops at the attempt budget, on permanent failure or excessive Retry-After', () => {
    expect(outcome(transient, 2, 2, now).status).toBe('DEAD_LETTERED');
    expect(outcome({ ...transient, retryAfterMs: 86400001 }, 1, 2, now).status).toBe(
      'DEAD_LETTERED',
    );
    expect(outcome({ ...transient, retryable: false }, 1, 2, now).status).toBe('FAILED');
  });
});
