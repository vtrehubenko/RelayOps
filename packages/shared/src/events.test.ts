import { describe, expect, it } from 'vitest';
import { eventListQuerySchema } from './events';
describe('event history query contract', () => {
  it('defaults and bounds pagination and rejects malformed filters', () => {
    expect(eventListQuerySchema.parse({}).limit).toBe(25);
    expect(eventListQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    for (const input of [
      { limit: 0 },
      { limit: 101 },
      { limit: 'bad' },
      { cursor: 'bad' },
      { endpointId: ['one', 'two'] },
      { workspaceId: 'other' },
    ])
      expect(eventListQuerySchema.safeParse(input).success).toBe(false);
  });
});
