import { it, expect } from 'vitest';
import { keyCreateSchema, notificationUpdateSchema } from './integrations';
import { endpointCreateSchema } from './endpoints';
it('requires explicit unique read scopes', () => {
  for (const scopes of [[], ['admin'], ['events:read', 'events:read']])
    expect(keyCreateSchema.safeParse({ name: 'CI', scopes }).success).toBe(false);
});
it('requires secrets on provider endpoints', () => {
  for (const provider of ['GITHUB', 'STRIPE'])
    expect(endpointCreateSchema.safeParse({ name: 'Test', provider }).success).toBe(false);
  expect(endpointCreateSchema.safeParse({ name: 'Test', provider: 'GENERIC' }).success).toBe(true);
});
it('only accepts direct Slack incoming webhook paths or explicit removal', () => {
  for (const suffix of [
    '.example.com/services/a/b/c',
    '/services/a/b/c?key=1',
    '/services/a/b/..',
    '@example.com/services/a/b/c',
    '/services/a/b/c#fragment',
  ]) {
    expect(
      notificationUpdateSchema.safeParse({ slackWebhook: 'https://hooks.slack.com' + suffix })
        .success,
    ).toBe(false);
  }
  expect(notificationUpdateSchema.safeParse({ slackWebhook: null }).success).toBe(true);
});
