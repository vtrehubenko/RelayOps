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
    { DELIVERY_ENABLED: 'yes' },
    { DELIVERY_TIMEOUT_MS: 99 },
    { DELIVERY_TIMEOUT_MS: 30001 },
    { DELIVERY_MAX_ATTEMPTS: 0 },
    { DELIVERY_MAX_ATTEMPTS: 21 },
    { DELIVERY_CONCURRENCY: 1.5 },
    { DELIVERY_CONCURRENCY: 33 },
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
  it('requires explicit delivery activation and bounds the transport deadline', () => {
    expect(validateEnvironment(valid).DELIVERY_ENABLED).toBe(false);
    expect(
      validateEnvironment({ ...valid, DELIVERY_ENABLED: 'true', DELIVERY_TIMEOUT_MS: '2500' }),
    ).toMatchObject({ DELIVERY_ENABLED: true, DELIVERY_TIMEOUT_MS: 2500 });
  });
});
