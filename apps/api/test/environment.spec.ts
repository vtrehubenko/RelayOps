import { validateEnvironment } from '../src/config/environment';

const valid = { DATABASE_URL: 'postgresql://localhost/relayops', REDIS_PASSWORD: 'test-only' };
describe('environment validation', () => {
  it('coerces ports and supplies development defaults', () => {
    expect(validateEnvironment({ ...valid, PORT: '3100' }).PORT).toBe(3100);
  });
  it.each([
    { PORT: 'oops' },
    { PORT: 70000 },
    { DATABASE_URL: '' },
    { REDIS_PASSWORD: '' },
    { WEB_ORIGIN: 'invalid' },
    { WEB_ORIGIN: 'http://localhost:3000/path' },
    { NODE_ENV: 'production', WEB_ORIGIN: 'http://localhost:3000' },
    { SECRETS_ENCRYPTION_KEY: 'too-short' },
    { WEBHOOK_INGESTION_ORIGIN: 'https://example.com/ingest' },
    {
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://relay.example.com',
      WEBHOOK_INGESTION_ORIGIN: 'http://api.example.com',
    },
  ])('rejects invalid configuration: %j', (override) => {
    expect(() => validateEnvironment({ ...valid, ...override })).toThrow('Invalid environment');
  });
  it('accepts explicit secure production origins and a valid encryption key', () => {
    expect(
      validateEnvironment({
        ...valid,
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://relay.example.com',
        WEBHOOK_INGESTION_ORIGIN: 'https://api.example.com',
        SECRETS_ENCRYPTION_KEY: 'ab'.repeat(32),
      }).NODE_ENV,
    ).toBe('production');
  });
});
