import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

async function register(browser, origin, name) {
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 1440, height: 950 } });
  page.setDefaultTimeout(15000);
  const email = randomUUID() + '@example.com';
  const password = randomBytes(24).toString('hex');
  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Workspace name').fill(name + ' workspace');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.waitForURL('**/dashboard');
  const workspace = page.locator('#workspace-select');
  await workspace.getByRole('option', { name: name + ' workspace' }).waitFor({ state: 'attached' });
  return { page, email, password, workspaceId: await workspace.inputValue() };
}

export async function checkBrowser(origin) {
  const browser = await chromium.launch();
  try {
    const { page, email, password, workspaceId } = await register(browser, origin, 'Owner');
    const session = (await page.context().cookies()).find(
      (cookie) => cookie.name === 'relayops_session',
    );
    assert.ok(session?.httpOnly && session.sameSite === 'Lax');
    await page.getByRole('navigation').getByRole('link', { name: 'Endpoints' }).click();
    const secret = randomBytes(32).toString('hex');
    await page.getByLabel('Endpoint name').fill('Invoice webhook');
    await page.getByLabel('Signing secret (optional)').fill(secret);
    await page.getByRole('button', { name: 'Create endpoint' }).click();
    await page.getByRole('heading', { name: 'Invoice webhook' }).waitFor();
    assert.equal(await page.getByLabel('Replace signing secret (optional)').inputValue(), '');
    const url = await page.locator('code').innerText();
    assert.match(url, /^http:\/\/localhost:3001\/ingest\/[a-f0-9]{48}$/);
    const raw = JSON.stringify({ invoice: randomUUID(), note: '<b>data only</b>' });
    const key = randomUUID();
    const post = (body) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
          'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex'),
          Authorization: 'Bearer do-not-display',
        },
        body,
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
    assert.equal((await post(raw + ' ')).status, 401);
    const accepted = await post(raw);
    assert.equal(accepted.status, 202);
    const { eventId, duplicate } = await accepted.json();
    assert.equal(duplicate, false);
    const replay = await post(raw);
    assert.equal(replay.status, 202);
    assert.deepEqual(await replay.json(), { eventId, duplicate: true });
    await page.getByRole('navigation').getByRole('link', { name: 'Events' }).click();
    await page.getByText('SIGNATURE VERIFIED', { exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Invoice webhook' }).count(), 1);
    await page.getByRole('link', { name: /Invoice webhook/ }).click();
    await page.waitForURL('**/events/' + eventId);
    const payload = page.getByTestId('event-payload');
    assert.equal(await payload.textContent(), raw);
    assert.equal(await payload.locator('b').count(), 0);
    const text = await page.locator('body').innerText();
    assert.ok(
      text.includes('[REDACTED]') && !text.includes('do-not-display') && !text.includes(secret),
    );
    console.log(
      'Registration, onboarding, signed ingestion, deduplication and safe rendering passed.',
    );

    const path = '/events/' + eventId;
    const outsider = await register(browser, origin, 'Other');
    assert.notEqual(outsider.workspaceId, workspaceId);
    const forbidden = await outsider.page.request.get('/api/workspaces/' + workspaceId + path);
    assert.equal(forbidden.status(), 404);
    await outsider.page.goto(path);
    await outsider.page.getByText('Event not found.', { exact: true }).waitFor();
    assert.equal(await outsider.page.getByTestId('event-payload').count(), 0);
    await page.locator('summary').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    assert.equal((await page.request.get('/api/auth/me')).status(), 401);
    await page.goto(path);
    await page.waitForURL('**/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/dashboard');
    await page.goto(path);
    assert.equal(await payload.textContent(), raw);
    console.log('Workspace isolation, sign-out, protected redirect and sign-in passed.');
  } finally {
    await browser.close();
  }
}
