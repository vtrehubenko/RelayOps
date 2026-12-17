import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';
import { configureApp } from '../src/configure-app';
import { tokenHash } from '../src/auth/auth.service';
import { PublicDnsResolver } from '../src/endpoints/destination-policy';
import { decryptSecret } from '../src/endpoints/secret-cipher';

describe('endpoint configuration and tenant isolation (real PostgreSQL)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let owner: string;
  let member: string;
  let outsider: string;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let endpointId: string;
  let siblingId: string;
  let destinationId: string;
  let ingestionUrl: string;
  const secret = 'Provider signing secret 938!';
  const base = () => `/workspaces/${workspaceId}/endpoints`;
  const send = (method: 'get' | 'post' | 'patch', path: string, session = owner) =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', session)
      .set('Origin', 'http://localhost:3000')
      .set('X-RelayOps-Client', 'web');

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PublicDnsResolver)
      .useValue({ addresses: async () => ['93.184.215.14'] })
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app, 'http://localhost:3000');
    await app.init();
    db = app.get(PrismaService);
    // Authentication itself is exercised by the auth suite; use real database sessions here.
    async function identity(role?: 'OWNER' | 'MEMBER') {
      const token = randomBytes(32).toString('hex');
      const user = await db.user.create({
        data: {
          name: 'Endpoint tester',
          email: `${randomUUID()}@example.com`,
          passwordHash: 'unusable-test-fixture',
          sessions: {
            create: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 600000) },
          },
        },
      });
      if (role) await db.workspaceMember.create({ data: { workspaceId, userId: user.id, role } });
      return `relayops_session=${token}`;
    }
    const workspace = await db.workspace.create({
      data: { name: 'Endpoints', slug: randomUUID() },
    });
    workspaceId = workspace.id;
    otherWorkspaceId = (await db.workspace.create({ data: { name: 'Other', slug: randomUUID() } }))
      .id;
    owner = await identity('OWNER');
    member = await identity('MEMBER');
    outsider = await identity();
    const ownerSession = await db.session.findUniqueOrThrow({
      where: { tokenHash: tokenHash(owner.split('=')[1]!) },
    });
    await db.workspaceMember.create({
      data: { workspaceId: otherWorkspaceId, userId: ownerSession.userId, role: 'OWNER' },
    });
  });
  afterAll(async () => {
    await app?.close();
  });

  it('creates unique stable ingestion URLs and encrypts write-only signing secrets', async () => {
    const first = await send('post', base())
      .send({ name: 'Billing', signingSecret: secret })
      .expect(201);
    endpointId = first.body.id as string;
    ingestionUrl = first.body.ingestionUrl as string;
    expect(ingestionUrl).toMatch(/^http:\/\/localhost:3001\/ingest\/[a-f0-9]{48}$/);
    expect(first.body.hasSigningSecret).toBe(true);
    expect(first.body.isActive).toBe(true);
    expect(JSON.stringify(first.body)).not.toContain(secret);
    expect(first.body.signingSecretCiphertext).toBeUndefined();
    const stored = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpointId } });
    expect(stored.signingSecretCiphertext).not.toContain(secret);
    expect(
      decryptSecret(
        stored.signingSecretCiphertext!,
        process.env.SECRETS_ENCRYPTION_KEY!,
        `${workspaceId}:${endpointId}`,
      ),
    ).toBe(secret);
    const second = await send('post', base()).send({ name: 'Billing' }).expect(201);
    siblingId = second.body.id as string;
    expect(second.body.ingestionUrl).not.toBe(ingestionUrl);
    expect(second.body.hasSigningSecret).toBe(false);
  });
  it('lists and reads only authorized endpoint data', async () => {
    const list = await send('get', base(), member).expect(200);
    expect(list.body).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toContain('Ciphertext');
    await send('get', `${base()}/${endpointId}`, member).expect(200);
    await send('get', base(), outsider).expect(404);
    await send('get', `/workspaces/${otherWorkspaceId}/endpoints/${endpointId}`).expect(404);
    await send('get', `${base()}/not-a-uuid`).expect(404);
    await request(app.getHttpServer()).get(base()).expect(401);
  });
  it('allows only owners to create and change endpoints, with CSRF and input checks', async () => {
    await send('post', base(), member).send({ name: 'Denied' }).expect(403);
    await send('patch', `${base()}/${endpointId}`, member).send({ isActive: false }).expect(403);
    await send('patch', `${base()}/${endpointId}`, outsider).send({ name: 'Denied' }).expect(404);
    await send('post', base()).send({ name: 'x', workspaceId: otherWorkspaceId }).expect(400);
    await send('patch', `${base()}/${endpointId}`).send({}).expect(400);
    await request(app.getHttpServer())
      .patch(`${base()}/${endpointId}`)
      .set('Cookie', owner)
      .send({ isActive: false })
      .expect(403);
  });
  it('renames, deactivates and reactivates without changing URL or secret', async () => {
    const previous = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpointId } });
    const updated = await send('patch', `${base()}/${endpointId}`)
      .send({ name: 'Renamed', isActive: false })
      .expect(200);
    expect(updated.body).toMatchObject({
      name: 'Renamed',
      isActive: false,
      ingestionUrl,
      hasSigningSecret: true,
    });
    expect(
      (await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpointId } }))
        .signingSecretCiphertext,
    ).toBe(previous.signingSecretCiphertext);
    expect(
      (await send('patch', `${base()}/${endpointId}`).send({ isActive: true }).expect(200)).body
        .isActive,
    ).toBe(true);
  });
  it('replaces and clears secrets without exposing them', async () => {
    const replacement = 'New provider signing secret';
    const result = await send('patch', `${base()}/${endpointId}`)
      .send({ signingSecret: replacement })
      .expect(200);
    expect(JSON.stringify(result.body)).not.toContain(replacement);
    const row = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpointId } });
    expect(
      decryptSecret(
        row.signingSecretCiphertext!,
        process.env.SECRETS_ENCRYPTION_KEY!,
        `${workspaceId}:${endpointId}`,
      ),
    ).toBe(replacement);
    const cleared = await send('patch', `${base()}/${endpointId}`)
      .send({ signingSecret: null })
      .expect(200);
    expect(cleared.body.hasSigningSecret).toBe(false);
    expect(
      (await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpointId } }))
        .signingSecretCiphertext,
    ).toBeNull();
  });
  it('fails secret writes safely when the server key is unavailable', async () => {
    const config = app.get(ConfigService);
    const original = config.get.bind(config);
    const spy = jest
      .spyOn(config, 'get')
      .mockImplementation((key: string) =>
        key === 'SECRETS_ENCRYPTION_KEY' ? undefined : original(key),
      );
    try {
      await send('post', base()).send({ name: 'Missing key', signingSecret: secret }).expect(503);
    } finally {
      spy.mockRestore();
    }
    expect(await db.webhookEndpoint.count({ where: { workspaceId, name: 'Missing key' } })).toBe(0);
  });
  it('creates, lists, reads, edits and toggles a destination', async () => {
    const path = `${base()}/${endpointId}/destinations`;
    const created = await send('post', path)
      .send({ name: 'Billing target', url: 'https://hooks.example.com/events' })
      .expect(201);
    destinationId = created.body.id as string;
    expect(created.body).toMatchObject({ workspaceId, endpointId, isActive: true });
    expect((await send('get', path, member).expect(200)).body).toHaveLength(1);
    await send('get', `${path}/${destinationId}`, member).expect(200);
    const changed = await send('patch', `${path}/${destinationId}`)
      .send({ name: 'New target', url: 'https://hooks.example.com/new', isActive: false })
      .expect(200);
    expect(changed.body).toMatchObject({
      name: 'New target',
      url: 'https://hooks.example.com/new',
      isActive: false,
    });
    expect(
      (await send('patch', `${path}/${destinationId}`).send({ isActive: true }).expect(200)).body
        .isActive,
    ).toBe(true);
  });
  it('rejects destination ID substitution, cross-tenant association and member writes', async () => {
    const path = `${base()}/${endpointId}/destinations`;
    await send('post', path, member)
      .send({ name: 'Denied', url: 'https://example.com' })
      .expect(403);
    await send('patch', `${path}/${destinationId}`, member).send({ isActive: false }).expect(403);
    await send('get', `${path}/${destinationId}`, outsider).expect(404);
    await send('get', `${base()}/${siblingId}/destinations/${destinationId}`).expect(404);
    await send('patch', `${base()}/${siblingId}/destinations/${destinationId}`)
      .send({ isActive: false })
      .expect(404);
    await send('post', `/workspaces/${otherWorkspaceId}/endpoints/${endpointId}/destinations`)
      .send({ name: 'Denied', url: 'https://example.com' })
      .expect(404);
    await expect(
      db.destination.create({
        data: {
          workspaceId: otherWorkspaceId,
          endpointId,
          name: 'Invalid FK',
          url: 'https://example.com',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
  it('rejects unsafe URLs and ownership input on destination creation/update', async () => {
    const path = `${base()}/${endpointId}/destinations`;
    for (const url of [
      'https://127.0.0.1',
      'https://169.254.169.254/latest/meta-data',
      'http://example.com',
      'https://user:pass@example.com',
    ]) {
      await send('post', path).send({ name: 'Unsafe', url }).expect(400);
      await send('patch', `${path}/${destinationId}`).send({ url }).expect(400);
    }
    await send('post', path)
      .send({ name: 'Injected', url: 'https://example.com', workspaceId: otherWorkspaceId })
      .expect(400);
  });
  it('limits API keys by tenant and explicit scope and permanently revokes access', async () => {
    const path = '/workspaces/' + workspaceId + '/api-keys';
    const input = { name: 'Monitor', scopes: ['events:read'] };
    await send('get', path, member).expect(403);
    await send('post', path, member).send(input).expect(403);
    await send('post', path)
      .send({ ...input, scopes: ['admin'] })
      .expect(400);
    const issued = await send('post', path).send(input).expect(201);
    const token = issued.body.token as string;
    const id = issued.body.id as string;
    expect(token).toMatch(/^ro_[a-f0-9]{64}$/);
    expect(issued.body.tokenHash).toBeUndefined();
    expect(Date.parse(issued.body.expiresAt) - Date.now()).toBeGreaterThan(89 * 86400000);
    const stored = await db.apiKey.findUniqueOrThrow({ where: { id } });
    expect(stored.tokenHash).toBe(tokenHash(token));
    const list = await send('get', path).expect(200);
    expect(list.text).not.toContain(token);
    expect(list.text).not.toContain(stored.tokenHash);
    const reports = (resource: string, tenant = workspaceId, key = token) =>
      request(app.getHttpServer())
        .get('/v1/workspaces/' + tenant + '/' + resource)
        .set('Authorization', 'Bearer ' + key);
    await reports('events').expect(200);
    await reports('events', otherWorkspaceId).expect(401);
    await reports('deliveries').expect(403);
    await reports('analytics').expect(403);
    await request(app.getHttpServer())
      .get(path)
      .set('Authorization', 'Bearer ' + token)
      .expect(401);
    await send('post', '/workspaces/' + otherWorkspaceId + '/api-keys/' + id + '/revoke').expect(
      404,
    );
    await send('post', path + '/' + id + '/revoke', member).expect(403);
    await send('post', path + '/' + id + '/revoke').expect(204);
    await reports('events').expect(401);
    const second = await send('post', path)
      .send({ name: 'Stats', scopes: ['analytics:read', 'deliveries:read'] })
      .expect(201);
    await reports('deliveries', workspaceId, second.body.token as string).expect(200);
    await reports(
      'analytics?from=2025-01-01&to=2025-01-02',
      workspaceId,
      second.body.token as string,
    ).expect(200);
    await reports('events', workspaceId, second.body.token as string).expect(403);
    await db.apiKey.update({
      where: { id: second.body.id as string },
      data: { expiresAt: new Date(0) },
    });
    await reports('deliveries', workspaceId, second.body.token as string).expect(401);
  });
  it('validates provider secrets and requires owners for encrypted notification preferences', async () => {
    await send('post', base()).send({ provider: 'STRIPE', name: 'Stripe' }).expect(400);
    const hook = await send('post', base())
      .send({ provider: 'STRIPE', name: 'Stripe', signingSecret: secret })
      .expect(201);
    expect(hook.body.provider).toBe('STRIPE');
    await send('patch', base() + '/' + hook.body.id)
      .send({ signingSecret: null })
      .expect(400);
    await send('patch', base() + '/' + hook.body.id)
      .send({ provider: 'GENERIC' })
      .expect(400);
    const path = '/workspaces/' + workspaceId + '/notifications';
    const slackWebhook = 'https://hooks.slack.com/services/example/team/' + randomUUID();
    await send('patch', path, member).send({ slackWebhook }).expect(403);
    await send('patch', path).send({ slackWebhook: 'https://example.com/' }).expect(400);
    expect((await send('get', path).expect(200)).body).toEqual({
      slackConfigured: false,
      inApp: true,
    });
    const result = await send('patch', path).send({ inApp: false, slackWebhook }).expect(200);
    expect(result.body).toEqual({ slackConfigured: true, inApp: false });
    const settings = await db.notificationSettings.findUniqueOrThrow({ where: { workspaceId } });
    expect(settings.slackCiphertext).not.toContain(slackWebhook);
    expect(
      decryptSecret(
        settings.slackCiphertext!,
        process.env.SECRETS_ENCRYPTION_KEY!,
        'slack:' + workspaceId,
      ),
    ).toBe(slackWebhook);
    expect((await send('get', path).expect(200)).body).toEqual(result.body);
    expect((await send('patch', path).send({ slackWebhook: null }).expect(200)).body).toEqual({
      slackConfigured: false,
      inApp: false,
    });
  });
  it('documents configuration routes and leaves ingestion POST-only', async () => {
    const spec = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(spec.body.paths['/workspaces/{workspaceId}/endpoints'].post).toBeDefined();
    expect(
      spec.body.paths[
        '/workspaces/{workspaceId}/endpoints/{endpointId}/destinations/{destinationId}'
      ].patch,
    ).toBeDefined();
    expect(
      spec.body.components.schemas.EndpointDto.properties.signingSecretCiphertext,
    ).toBeUndefined();
    await request(app.getHttpServer()).get(new URL(ingestionUrl).pathname).expect(404);
  });
});
