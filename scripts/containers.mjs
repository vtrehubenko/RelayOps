import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

const secret = () => randomBytes(32).toString('hex');
const project = 'relayops-qa-' + secret().slice(0, 12);
const env = {
  ...process.env,
  COMPOSE_DISABLE_ENV_FILE: '1',
  COMPOSE_PROFILES: '',
  RELEASE_ID: project,
  RELAYOPS_HOST: 'relayops.example.com',
  POSTGRES_PASSWORD: secret(),
  REDIS_PASSWORD: secret(),
  SECRETS_ENCRYPTION_KEY: secret(),
  PAYLOAD_RETENTION_DAYS: '7',
  DELIVERY_ALLOWED_HOSTS: 'receiver.example.com',
  DELIVERY_ENABLED: 'true',
  ALLOW_REGISTRATION: 'false',
  API_BIND_PORT: '0',
  WEB_BIND_PORT: '0',
};
function compose(args, demo = false, verbose = false, input) {
  return execFileSync(
    'docker',
    [
      'compose',
      '-p',
      project,
      '-f',
      'compose.release.yml',
      ...(demo ? ['-f', 'compose.demo.yml'] : ['--profile', 'delivery']),
      ...args,
    ],
    {
      env,
      input,
      encoding: 'utf8',
      stdio: [input ? 'pipe' : 'ignore', verbose ? 'inherit' : 'pipe', 'inherit'],
      timeout: 600000,
    },
  )?.trim();
}
function address(service, port) {
  const host = compose(['port', service, String(port)]);
  assert.match(host, /^127\.0\.0\.1:\d+$/);
  return 'http://' + host;
}
async function check(url, expected) {
  for (let i = 0; i < 30; i++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) }).catch(() => null);
    if (response?.status === expected) return response;
    await setTimeout(1000);
  }
  throw new Error('Unexpected status at ' + url + ', expected ' + expected);
}
const demo = JSON.parse(compose(['config', '--format', 'json'], true));
assert.equal(demo.services.api.environment.DELIVERY_ENABLED, 'false');
assert.equal(demo.services.api.environment.ALLOW_REGISTRATION, 'false');
assert.equal(demo.services.worker, undefined);
try {
  compose(['build', 'migrate', 'web'], false, true);
  compose(['up', '-d', '--no-build', '--pull', 'missing', '--wait', '--wait-timeout', '120']);
  const api = address('api', 3001);
  const web = address('web', 3000);
  await check(web, 200);
  await check(web + '/api/health/ready', 200);
  await check(api + '/docs-json', 404);
  const pg = (...args) => compose(['exec', '-T', 'postgres', ...args]);
  pg('pg_dump', '-U', 'relayops', '-Fc', '-f', '/tmp/verify.dump', 'relayops');
  pg('createdb', '-U', 'relayops', 'restore_test');
  pg(
    'pg_restore',
    '-U',
    'relayops',
    '--exit-on-error',
    '--no-owner',
    '-d',
    'restore_test',
    '/tmp/verify.dump',
  );
  assert.ok(
    Number(
      pg(
        'psql',
        '-U',
        'relayops',
        '-d',
        'restore_test',
        '-Atc',
        'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL',
      ),
    ) >= 8,
  );
  compose(['stop', 'redis']);
  await check(api + '/health/ready', 503);
  await check(api + '/health', 200);
  compose(['start', 'redis']);
  await check(api + '/health/ready', 200);
  compose(['stop', 'web', 'worker', 'api']);
  for (const name of ['worker', 'api']) {
    const log = compose(['logs', '--no-log-prefix', name]);
    assert.ok(log.includes('shutdown.complete'), name + ' did not finish shutdown');
    assert.ok(!log.includes(env.REDIS_PASSWORD) && !log.includes(env.POSTGRES_PASSWORD));
  }
  compose(['up', '-d', '--no-build', '--wait', '--wait-timeout', '120'], true);
  const account = { name: 'Test guest', email: 'guest@example.com', password: secret() };
  compose(['exec', '-T', 'api', 'node', 'dist/provision.js'], true, false, JSON.stringify(account));
  assert.equal(
    pg(
      'psql',
      '-U',
      'relayops',
      '-Atc',
      'SELECT count(*) FROM "WebhookEvent" WHERE "signatureVerified"',
    ),
    '1',
  );
  assert.equal(pg('psql', '-U', 'relayops', '-Atc', 'SELECT count(*) FROM "Delivery"'), '0');
  const login = await fetch(address('web', 3000) + '/api/auth/login', {
    method: 'POST',
    headers: {
      Origin: 'https://' + env.RELAYOPS_HOST,
      'X-RelayOps-Client': 'web',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(login.status, 200);
  assert.match(
    login.headers.get('set-cookie') ?? '',
    /^__Host-relayops-session=.*HttpOnly.*Secure/,
  );
  console.log('Release containers, migration, restore, readiness recovery and shutdown passed.');
} finally {
  // Only volumes owned by this randomly named test project are disposable.
  compose(['down', '--volumes', '--rmi', 'local']);
}
