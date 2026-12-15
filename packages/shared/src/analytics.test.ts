import { describe, expect, it } from 'vitest';
import { analyticsQuerySchema } from './analytics';

describe('analytics filters', () => {
  const year = { from: '2024-01-01', to: '2024-12-31' };
  it('accepts inclusive single days and a full leap year', () => {
    expect(analyticsQuerySchema.parse(year)).toEqual(year);
    expect(analyticsQuerySchema.safeParse({ ...year, to: year.from }).success).toBe(true);
  });
  it('rejects invalid dates, reversed or oversized windows and unknown filters', () => {
    for (const input of [
      {},
      { from: '2023-02-29' },
      { from: '0000-01-01' },
      { from: '2025-01-01' },
      { to: '2025-01-01' },
      { from: '2024-01-01T00:00:00Z' },
      { endpointId: 'bad' },
      { workspaceId: 'other' },
      { to: [year.to] },
    ]) {
      expect(
        analyticsQuerySchema.safeParse(Object.keys(input).length ? { ...year, ...input } : input)
          .success,
      ).toBe(false);
    }
  });
});
