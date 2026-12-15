import type { DeliveryResult } from './http-client';

const dayMs = 86_400_000;

export function retryAfterMs(value: string | undefined, now: number): number {
  const header = value?.trim();
  if (!header) return 0;
  if (/^\d+$/.test(header)) return Number(header) * 1000;
  // Date.parse accepts unrelated strings such as "-1". Require a canonical HTTP date.
  const date = new Date(header);
  if (!Number.isFinite(date.getTime()) || date.toUTCString() !== header) return 0;
  return Math.max(0, date.getTime() - now);
}

export function outcome(
  result: DeliveryResult,
  attempt: number,
  limit: number,
  now: Date,
  random = Math.random(),
) {
  if (!result.errorCode) return { status: 'SUCCEEDED', finishedAt: now } as const;
  if (!result.retryable) return { status: 'FAILED', finishedAt: now } as const;
  const minimum = result.retryAfterMs ?? 0;
  // Never send earlier than a server asks, or keep unbounded schedules.
  if (attempt >= limit || minimum > dayMs)
    return { status: 'DEAD_LETTERED', finishedAt: now } as const;
  const ceiling = Math.min(900_000, 2000 * 2 ** (attempt - 1));
  const delay = Math.max(minimum, Math.round((ceiling * (1 + random)) / 2));
  return {
    status: 'RETRY_SCHEDULED',
    nextAttemptAt: new Date(now.getTime() + delay),
    finishedAt: null,
  } as const;
}
