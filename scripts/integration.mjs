import { createRequire } from 'node:module';
import { randomUUID, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const api = new URL('../apps/api/', import.meta.url);
const localEnv = new URL('.env', api);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);
if (!process.env.DATABASE_URL || !process.env.REDIS_PASSWORD)
  throw new Error('DATABASE_URL and REDIS_PASSWORD are required for integration tests.');
const requireApi = createRequire(new URL('package.json', api));
const { PrismaClient } = requireApi('@prisma/client');
const Redis = requireApi('ioredis');
const schema = `test_${randomUUID().replaceAll('-', '')}`;
const url = new URL(process.env.DATABASE_URL);
const demo = process.argv.includes('--demo');
if (demo) {
  const local = ['127.0.0.1', 'localhost', '[::1]'];
  if (!local.includes(url.hostname) || !local.includes(process.env.REDIS_HOST ?? 'localhost'))
    throw new Error('Use local PostgreSQL and Redis for the demo.');
}
url.searchParams.set('schema', schema);
const env = {
  ...process.env,
  DATABASE_URL: url.toString(),
  NODE_ENV: 'test',
  ALLOW_REGISTRATION: 'true',
  DELIVERY_ALLOWED_HOSTS: '',
  PAYLOAD_RETENTION_DAYS: '365',
  DELIVERY_ENABLED: 'false',
  REDIS_KEY_PREFIX: schema,
  WEB_ORIGIN: 'http://localhost:3000',
  WEBHOOK_INGESTION_ORIGIN: 'http://localhost:3001',
  SECRETS_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
};
const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
const redis = new Redis({
  host: env.REDIS_HOST ?? 'localhost',
  port: Number(env.REDIS_PORT ?? 6379),
  password: env.REDIS_PASSWORD,
  maxRetriesPerRequest: 1,
  retryStrategy: () => null,
});
redis.on('error', () => {});
try {
  await redis.ping();
  execFileSync(
    process.execPath,
    [requireApi.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
    { cwd: api, env, stdio: 'inherit' },
  );
  if (demo) {
    const { runDemo } = await import('./demo.mjs');
    await runDemo(env, db);
  } else if (process.argv.includes('--live') || process.argv.includes('--browser')) {
    const { withTestServers, checkLive } = await import('./live-smoke.mjs');
    if (process.argv.includes('--browser')) {
      const { checkBrowser } = await import('./browser.mjs');
      await withTestServers(env, checkBrowser);
    } else {
      await withTestServers(env, (origin) => checkLive(db, origin));
    }
  } else {
    execFileSync(
      process.execPath,
      [
        requireApi.resolve('jest/bin/jest'),
        '--config',
        'jest.integration.config.cjs',
        '--runInBand',
      ],
      { cwd: api, env, stdio: 'inherit' },
    );
  }
  if (!demo) console.log('Integration suite passed using an isolated database schema.');
} finally {
  // Only the randomly generated schema and Redis namespace from this run are removed.
  await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.$disconnect();
  const keys = await redis.keys(`${schema}:*`).catch(() => []);
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
}
