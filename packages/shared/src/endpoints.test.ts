import { describe, expect, it } from 'vitest';
import { endpointCreateSchema, endpointUpdateSchema, destinationCreateSchema } from './endpoints';
describe('endpoint configuration contracts', () => {
  it('normalizes names and rejects ownership injection and empty updates', () => {
    expect(endpointCreateSchema.parse({ name: '  Billing  ' })).toEqual({ name: 'Billing' });
    expect(endpointCreateSchema.safeParse({ name: 'Billing', workspaceId: 'other' }).success).toBe(
      false,
    );
    expect(endpointUpdateSchema.safeParse({}).success).toBe(false);
    expect(endpointUpdateSchema.safeParse({ isActive: 'false' }).success).toBe(false);
  });
  it('distinguishes preserved, replaced and cleared secrets', () => {
    expect(endpointUpdateSchema.parse({ name: 'Billing' }).signingSecret).toBeUndefined();
    expect(endpointUpdateSchema.parse({ signingSecret: null }).signingSecret).toBeNull();
    expect(
      endpointCreateSchema.safeParse({ name: 'Billing', signingSecret: 'short' }).success,
    ).toBe(false);
    expect(
      endpointUpdateSchema.parse({ signingSecret: 'long provider secret' }).signingSecret,
    ).toBe('long provider secret');
  });
  it('requires a valid destination without accepting arbitrary fields', () => {
    expect(
      destinationCreateSchema.safeParse({ name: 'Billing', url: 'https://example.com/hooks' })
        .success,
    ).toBe(true);
    expect(
      destinationCreateSchema.safeParse({ name: 'Billing', url: 'file:///etc/passwd' }).success,
    ).toBe(false);
    expect(
      destinationCreateSchema.safeParse({
        name: 'Billing',
        url: 'https://example.com',
        endpointId: 'other',
      }).success,
    ).toBe(false);
  });
});
