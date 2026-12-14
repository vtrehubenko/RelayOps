import { describe, expect, it } from 'vitest';
import { deliveryListQuerySchema } from './deliveries';
describe('delivery read contracts', () => {
  it('bounds pages and rejects invalid cursors or ownership parameters', () => {
    expect(deliveryListQuerySchema.parse({}).limit).toBe(25);
    expect(deliveryListQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    for (const input of [{ limit: 101 }, { limit: 0 }, { cursor: 'bad' }, { workspaceId: 'other' }])
      expect(deliveryListQuerySchema.safeParse(input).success).toBe(false);
  });
});
