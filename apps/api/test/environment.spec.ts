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
  ])('rejects invalid configuration: %j', (override) => {
    expect(() => validateEnvironment({ ...valid, ...override })).toThrow('Invalid environment');
  });
});
