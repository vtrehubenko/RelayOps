import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { URLSearchParams } from 'node:url';

// Exercise the built Next rewrite, not just a direct connection to Nest.
const api = new URL('../apps/api/', import.meta.url);
const requireApi = createRequire(new URL('package.json', api));
export async function withTestServers(env, check, apiEntry = 'dist/main.js') {
  const web = new URL('../apps/web/', import.meta.url);
  const routes = JSON.parse(readFileSync(new URL('.next/routes-manifest.json', web), 'utf8'));
  const target = routes.rewrites.afterFiles.find(
    (row) => row.source === '/api/:path*',
  )?.destination;
  assert.match(
    target ?? '',
    /^http:\/\/(?:localhost|127\.0\.0\.1):3001\/:path\*$/,
    'Build with the default local API URL first.',
  );
  assert.match(env.REDIS_KEY_PREFIX, /^test_[a-f0-9]{32}$/);
  assert.equal(new URL(env.DATABASE_URL).searchParams.get('schema'), env.REDIS_KEY_PREFIX);
  const origin = 'http://127.0.0.1:3197';
  const requireWeb = createRequire(new URL('package.json', web));
  const processes = [];
  async function start(cwd, args, settings, url) {
    const probe = createServer();
    probe.listen(Number(new URL(url).port), '127.0.0.1');
    await once(probe, 'listening');
    await new Promise((resolve) => probe.close(resolve));
    const child = spawn(process.execPath, args, { cwd, env: settings, stdio: 'inherit' });
    processes.push(child);
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null)
        throw new Error('Test server exited. Check ports 3001 and 3197.');
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => null);
      if (response?.ok) return;
      await setTimeout(500);
    }
    throw new Error('Test server did not start');
  }
  try {
    await start(
      api,
      [apiEntry],
      { ...env, WEB_ORIGIN: origin, PORT: '3001' },
      'http://127.0.0.1:3001/health',
    );
    await start(
      web,
      [requireWeb.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '3197'],
      { NODE_ENV: 'production', PATH: process.env.PATH, API_URL: 'http://127.0.0.1:3001' },
      origin,
    );
    await check(origin);
  } finally {
    await Promise.all(
      processes.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = once(child, 'exit');
        child.kill();
        const force = globalThis.setTimeout(() => child.kill('SIGKILL'), 5000);
        try {
          await exited;
        } finally {
          globalThis.clearTimeout(force);
        }
      }),
    );
  }
}

export async function checkLive(db, origin) {
  const { WebSocket } = requireApi('ws');
  let socket;
  try {
    const workspace = await db.workspace.create({
      data: { name: 'Live smoke', slug: randomUUID() },
    });
    const token = randomBytes(32).toString('hex');
    await db.user.create({
      data: {
        email: randomUUID() + '@example.com',
        name: 'Test member',
        passwordHash: 'unusable-test-fixture',
        memberships: { create: { workspaceId: workspace.id, role: 'OWNER' } },
        sessions: {
          create: {
            tokenHash: createHash('sha256').update(token).digest('hex'),
            expiresAt: new Date(Date.now() + 60000),
          },
        },
      },
    });
    const endpoint = await db.webhookEndpoint.create({
      data: {
        name: 'Probe',
        workspaceId: workspace.id,
        publicId: randomBytes(24).toString('hex'),
      },
    });
    const headers = { Cookie: 'relayops_session=' + token };
    socket = new WebSocket(origin.replace(/^http/, 'ws') + '/api/live/' + workspace.id, {
      headers,
      origin,
      handshakeTimeout: 10000,
    });
    const read = async () =>
      JSON.parse(
        (await once(socket, 'message', { signal: AbortSignal.timeout(15000) }))[0].toString(),
      );
    assert.deepEqual(await read(), { workspaceId: workspace.id, type: 'ready' });
    const [hint, response] = await Promise.all([
      read(),
      fetch(origin + '/api/ingest/' + endpoint.publicId, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(10000),
      }),
    ]);
    assert.equal(response.status, 202);
    const { eventId } = await response.json();
    assert.deepEqual(hint, { workspaceId: workspace.id, type: 'event', eventId });
    const dashboard = await fetch(origin + '/api/workspaces/' + workspace.id + '/dashboard', {
      headers,
    });
    const snapshot = await dashboard.json();
    assert.equal(snapshot.receivedEvents, 1);
    const day = snapshot.traffic.find((row) => row.count === 1).day;
    const filters = new URLSearchParams({ from: day, to: day, endpointId: endpoint.id });
    const analytics = await fetch(
      origin + '/api/workspaces/' + workspace.id + '/analytics?' + filters,
      {
        headers,
        signal: AbortSignal.timeout(10000),
      },
    );
    assert.equal(analytics.status, 200);
    const report = await analytics.json();
    assert.deepEqual(report.days, [
      { day, events: 1, successful: 0, failed: 0, successRate: null },
    ]);
    assert.equal(report.latency.samples, 0);
    const keys = origin + '/api/workspaces/' + workspace.id + '/api-keys';
    const ownerHeaders = {
      ...headers,
      Origin: origin,
      'Content-Type': 'application/json',
      'X-RelayOps-Client': 'web',
    };
    const issue = await fetch(keys, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ name: 'Temporary client', scopes: ['events:read'] }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(issue.status, 201);
    const key = await issue.json();
    const list = () =>
      fetch(origin + '/api/v1/workspaces/' + workspace.id + '/events', {
        headers: { Authorization: 'Bearer ' + key.token },
        signal: AbortSignal.timeout(10000),
      });
    const result = await list();
    assert.equal(result.status, 200);
    const { items } = await result.json();
    assert.equal(items.length, 1);
    assert.equal(items[0].id, eventId);
    assert.equal(
      'bodyText' in items[0] || 'bodyBase64' in items[0] || 'headers' in items[0],
      false,
    );
    const revoke = await fetch(keys + '/' + key.id + '/revoke', {
      method: 'POST',
      headers: ownerHeaders,
      body: '{}',
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(revoke.status, 204);
    assert.equal((await list()).status, 401);
    console.log(
      'WebSocket, ingestion, analytics, scoped API access and revocation passed through Next.js.',
    );
  } finally {
    socket?.terminate();
  }
}
