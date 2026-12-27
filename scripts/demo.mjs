import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { setTimeout } from 'node:timers/promises';
import { withTestServers } from './live-smoke.mjs';

const api = 'http://127.0.0.1:3001';
const email = 'alex@example.test';
const password = randomBytes(18).toString('base64url');
const signingSecret = randomBytes(32).toString('hex');

export async function runDemo(env, db) {
  const automated = process.argv.includes('--verify') || process.argv.includes('--screenshots');
  if (!automated && (!process.stdin.isTTY || !process.stdout.isTTY))
    throw new Error('Use an interactive terminal for pnpm demo or run pnpm demo:verify.');
  await withTestServers(
    {
      ...env,
      WEBHOOK_INGESTION_ORIGIN: api,
      DELIVERY_ENABLED: 'true',
      DELIVERY_CONCURRENCY: '3',
      DELIVERY_MAX_ATTEMPTS: '3',
      DELIVERY_TIMEOUT_MS: '5000',
    },
    async (origin) => {
      let cookie;
      async function request(path, data, expected = data ? 201 : 200) {
        const response = await fetch(origin + '/api' + path, {
          method: data ? 'POST' : 'GET',
          headers: {
            Origin: origin,
            'X-RelayOps-Client': 'web',
            'Content-Type': 'application/json',
            ...(cookie && { Cookie: cookie }),
          },
          ...(data && { body: JSON.stringify(data) }),
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        });
        assert.equal(response.status, expected, path + ' returned ' + response.status);
        cookie ??= response.headers.get('set-cookie')?.split(';')[0];
        return response.json();
      }
      await request('/auth/register', { name: 'Alex Morgan', email, password });
      const workspace = await request('/workspaces', { name: 'Northstar Demo' });
      const base = '/workspaces/' + workspace.id;
      const endpoint = await request(base + '/endpoints', {
        name: 'Invoice payments',
        signingSecret,
      });
      const targets = base + '/endpoints/' + endpoint.id + '/destinations';
      await request(targets, { name: 'Blocked', url: 'https://receiver.example.com/other' }, 400);
      await request(targets, {
        name: 'Billing ledger',
        url: 'https://receiver.example.com/invoices',
      });
      assert.equal(new URL(endpoint.ingestionUrl).origin, api);

      async function send(scenario) {
        const body = JSON.stringify(
          {
            demo: true,
            event: 'invoice.paid',
            invoice: 'INV-' + randomUUID().slice(0, 8),
            amount: 14900,
            currency: 'USD',
            scenario,
          },
          null,
          2,
        );
        const response = await fetch(endpoint.ingestionUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': randomUUID(),
            'X-Hub-Signature-256':
              'sha256=' + createHmac('sha256', signingSecret).update(body).digest('hex'),
          },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
        assert.equal(response.status, 202);
        const { eventId } = await response.json();
        const event = await request(base + '/events/' + eventId);
        assert.equal(event.signatureVerified, true);
        assert.equal(event.bodyText, body);
        return eventId;
      }
      async function inspect(id, expected) {
        const deadline = Date.now() + 60000;
        let count = 0;
        while (Date.now() < deadline) {
          const { items } = await request(base + '/events/' + id + '/deliveries');
          if (items.length) {
            const delivery = await request(base + '/deliveries/' + items[0].id);
            const codes = delivery.attempts
              .filter((a) => a.finishedAt)
              .reverse()
              .map((a) => a.statusCode);
            if (codes.length > count) {
              for (const code of codes.slice(count))
                console.log('Attempt ' + ++count + ' · HTTP ' + code);
            }
            if (['SUCCEEDED', 'FAILED', 'DEAD_LETTERED'].includes(delivery.status)) {
              assert.deepEqual(codes, expected);
              assert.equal(delivery.status, expected.at(-1) === 204 ? 'SUCCEEDED' : 'FAILED');
              return;
            }
          }
          await setTimeout(400);
        }
        throw new Error('Timed out waiting for demo delivery.');
      }
      await history(db, workspace.id, send);
      const start = new Date().toISOString().slice(0, 10);
      const paid = await send('paid');
      await inspect(paid, [204]);
      await inspect(await send('invalid'), [422]);
      if (!automated) {
        console.log('Local demo · ' + origin + '/login');
        console.log('Sign in with ' + email + ' and this temporary password');
        console.log(password);
        console.log('Inspect the paid invoice at ' + origin + '/events/' + paid);
      }
      async function outage() {
        const id = await send('outage');
        console.log('Watch delivery at ' + origin + '/events/' + id);
        await inspect(id, [503, 429, 204]);
        const end = new Date().toISOString().slice(0, 10);
        const report = await request(base + '/analytics?from=' + start + '&to=' + end);
        assert.ok(report.totals.successful >= 2 && report.totals.failed >= 1);
        for (const code of [422, 429, 503])
          assert.ok(report.httpErrors.some((item) => item.statusCode === code));
        console.log('Recovery verified. Inspect Deliveries and Analytics in Northstar Demo.');
      }
      if (automated) {
        await outage();
        if (process.argv.includes('--screenshots')) await screenshots(origin);
        return;
      }
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      terminal.on('SIGINT', () => terminal.close());
      terminal.setPrompt('Press Enter to simulate an outage, or q then Enter to quit. ');
      try {
        terminal.prompt();
        for await (const line of terminal) {
          if (line.trim() === 'q') break;
          await outage();
          terminal.prompt();
        }
      } finally {
        terminal.close();
        process.stdin.pause();
      }
    },
    'dist/demo/test/demo-server.js',
  );
}

// Spread completed fixture requests across six earlier UTC days. Keep measured durations and responses.
async function history(db, workspaceId, send) {
  const volumes = [4, 7, 5, 9, 6, 8];
  const offsets = new Map();
  for (const [index, count] of volumes.entries()) {
    for (let n = 0; n < count; n++) {
      const id = await send(n === 1 && index % 2 ? 'invalid' : 'paid');
      offsets.set(id, volumes.length - index);
    }
  }
  const where = { workspaceId, id: { in: [...offsets.keys()] } };
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const events = await db.webhookEvent.findMany({
      where: {
        ...where,
        dispatch: { processedAt: { not: null } },
        deliveries: { some: { finishedAt: { not: null } } },
      },
      include: { dispatch: true, deliveries: { include: { attempts: true } } },
    });
    if (events.length !== offsets.size) {
      await setTimeout(500);
      continue;
    }
    await db.$transaction(
      events.map((event) => {
        const delivery = event.deliveries[0];
        const attempt = delivery.attempts[0];
        const shift = (time) => time && new Date(time.getTime() - offsets.get(event.id) * 86400000);
        const times = (row) => ({
          startedAt: shift(row.startedAt),
          finishedAt: shift(row.finishedAt),
        });
        return db.webhookEvent.update({
          where: { workspaceId, id: event.id },
          data: {
            receivedAt: shift(event.receivedAt),
            dispatch: {
              update: {
                createdAt: shift(event.dispatch.createdAt),
                processedAt: shift(event.dispatch.processedAt),
              },
            },
            deliveries: {
              update: {
                where: { id: delivery.id },
                data: {
                  createdAt: shift(delivery.createdAt),
                  queuedAt: shift(delivery.queuedAt),
                  ...times(delivery),
                  attempts: { update: { where: { id: attempt.id }, data: times(attempt) } },
                },
              },
            },
          },
        });
      }),
    );
    console.log(
      'Demo history · ' + offsets.size + ' synthetic invoices distributed over six prior days.',
    );
    return;
  }
  throw new Error('Demo history did not finish.');
}

async function screenshots(origin) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      baseURL: origin,
      viewport: { width: 1440, height: 1024 },
      timezoneId: 'UTC',
      locale: 'en-US',
    });
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/dashboard');
    const capture = async (name) => {
      await page.evaluate(() => globalThis.document.fonts.ready);
      await page.screenshot({
        path: 'docs/images/' + name + '.png',
        animations: 'disabled',
        fullPage: name === 'analytics',
      });
    };
    await page.locator('.delivery-row').first().waitFor();
    await page.locator('.metrics').waitFor();
    await capture('overview');
    await page.goto('/deliveries');
    await page.locator('.delivery-row').filter({ hasText: '3 attempts' }).click();
    await page.getByText(/HTTP 503/).waitFor();
    await capture('history');
    await page.goto('/analytics');
    await page.getByRole('button', { name: '7 days' }).click();
    await page.getByRole('heading', { name: 'Top HTTP errors' }).waitFor();
    await capture('analytics');
  } finally {
    await browser.close();
  }
}
