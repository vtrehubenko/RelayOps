import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';

const requireWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
const processes = [];

function start(args, cwd, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: new URL(cwd, import.meta.url),
    env: { ...process.env, ...env },
    stdio: 'inherit',
    windowsHide: true,
  });
  processes.push(child);
}

async function waitFor(url) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (processes.some((child) => child.exitCode !== null)) {
      throw new Error('An application exited before becoming ready');
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) return response;
    } catch {
      /* Retry while applications start. */
    }
    await setTimeout(1000);
  }
  throw new Error(`Application did not become ready: ${url}`);
}

try {
  start(['dist/main.js'], '../apps/api/', {
    PORT: '3101',
    WEB_ORIGIN: 'http://localhost:3100',
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://localhost/relayops',
    REDIS_PASSWORD: process.env.REDIS_PASSWORD ?? 'smoke-test-only',
  });
  start([requireWeb.resolve('next/dist/bin/next'), 'start', '-p', '3100'], '../apps/web/', {
    API_URL: 'http://127.0.0.1:3101',
  });
  const health = await (await waitFor('http://127.0.0.1:3101/health')).json();
  assert.equal(health.status, 'ok');
  assert.equal(health.service, 'relayops-api');
  const cors = await fetch('http://127.0.0.1:3101/health', {
    headers: { Origin: 'http://localhost:3100' },
  });
  assert.equal(cors.headers.get('access-control-allow-origin'), 'http://localhost:3100');
  const html = await (await waitFor('http://127.0.0.1:3100')).text();
  assert.ok(html.includes('Reliable webhooks'));
  assert.ok(html.includes('Backend connection'));
  const spec = await (await fetch('http://127.0.0.1:3101/docs-json')).json();
  assert.ok(spec.paths['/health'].get.responses['200']);
  const protectedPage = await fetch('http://127.0.0.1:3100/dashboard', { redirect: 'manual' });
  assert.equal(protectedPage.status, 307);
  assert.ok(protectedPage.headers.get('location')?.includes('/login'));
  console.log('Smoke checks passed: API health, CORS, OpenAPI, and frontend HTML.');
} finally {
  for (const child of processes) child.kill();
}
