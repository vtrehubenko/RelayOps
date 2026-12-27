import 'reflect-metadata';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/database/prisma.service';
import { tokenHash } from '../src/auth/auth.service';
import { encryptSecret } from '../src/endpoints/secret-cipher';
import { MAX_WEBHOOK_BODY_BYTES } from '../src/ingestion/payload';
import { ReadinessService } from '../src/health/readiness.service';
import { redisLink } from './helpers/redis-link';
import { validateEnvironment } from '../src/config/environment';

describe('durable webhook ingestion (real PostgreSQL and Redis)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let redis: Redis;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let endpointId: string;
  let signedId: string;
  let publicId: string;
  let signedPublicId: string;
  let cookie: string;
  let outsiderCookie: string;
  const secret = 'Provider signing secret for ingestion';
  const raw = '{ "event": "invoice.paid", "unicode": "Привет" }\n';
  const signature = (body: string | Buffer) =>
    `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const post = (body: string | Buffer, id = publicId, contentType = 'application/json') =>
    request(app.getHttpServer()).post(`/ingest/${id}`).set('Content-Type', contentType).send(body);
  const get = (path: string, session = cookie) =>
    request(app.getHttpServer()).get(path).set('Cookie', session);
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app, 'http://localhost:3000');
    await app.init();
    db = app.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST ?? 'localhost',
      port: Number(process.env.REDIS_PORT ?? 6379),
      password: process.env.REDIS_PASSWORD,
    });
    workspaceId = (await db.workspace.create({ data: { name: 'Ingestion', slug: randomUUID() } }))
      .id;
    otherWorkspaceId = (await db.workspace.create({ data: { name: 'Other', slug: randomUUID() } }))
      .id;
    async function identity(member: boolean) {
      const token = randomBytes(32).toString('hex');
      await db.user.create({
        data: {
          name: 'Reader',
          email: `${randomUUID()}@example.com`,
          passwordHash: 'unusable-test-fixture',
          sessions: {
            create: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 600000) },
          },
          memberships: {
            create: { workspaceId: member ? workspaceId : otherWorkspaceId, role: 'MEMBER' },
          },
        },
      });
      return `relayops_session=${token}`;
    }
    cookie = await identity(true);
    outsiderCookie = await identity(false);
    publicId = randomBytes(24).toString('hex');
    signedPublicId = randomBytes(24).toString('hex');
    signedId = randomUUID();
    endpointId = (
      await db.webhookEndpoint.create({ data: { workspaceId, name: 'Unsigned', publicId } })
    ).id;
    await db.webhookEndpoint.create({
      data: {
        id: signedId,
        workspaceId,
        name: 'Signed',
        publicId: signedPublicId,
        signingSecretCiphertext: encryptSecret(
          secret,
          process.env.SECRETS_ENCRYPTION_KEY!,
          `${workspaceId}:${signedId}`,
        ),
      },
    });
  });
  beforeEach(async () => {
    const keys = await redis.keys(`${process.env.REDIS_KEY_PREFIX}:ingest-*`);
    if (keys.length) await redis.del(...keys);
  });
  afterAll(async () => {
    redis?.disconnect();
    await app?.close();
  });

  it('checks migrated storage and Redis and recovers after an interrupted probe', async () => {
    await request(app.getHttpServer()).get('/health/ready').expect(200, { status: 'ready' });
    const env = validateEnvironment(process.env);
    const link = await redisLink(env.REDIS_HOST, env.REDIS_PORT);
    const probe = new ReadinessService(
      db,
      new ConfigService({ ...env, REDIS_HOST: '127.0.0.1', REDIS_PORT: link.port }),
    );
    try {
      link.interrupt();
      expect(await Promise.all([probe.ready(), probe.ready()])).toEqual([false, false]);
      link.restore();
      await new Promise((resolve) => setTimeout(resolve, 1100));
      expect(await probe.ready()).toBe(true);
      probe.drain();
      expect(await probe.ready()).toBe(false);
    } finally {
      probe.onModuleDestroy();
      await link.close();
    }
  });
  it('accepts without a session/CSRF token only after event and outbox persistence', async () => {
    const response = await post(raw)
      .set('Authorization', 'Bearer should-not-be-stored')
      .set('X-Custom-Secret', 'private')
      .set('X-GitHub-Event', 'push')
      .expect(202);
    const event = await db.webhookEvent.findUniqueOrThrow({
      where: { id: response.body.eventId as string },
      include: { dispatch: true },
    });
    expect(Buffer.from(event.rawBody).toString()).toBe(raw);
    expect(event).toMatchObject({
      workspaceId,
      endpointId,
      signatureVerified: false,
      bodyFormat: 'JSON',
      bodySize: Buffer.byteLength(raw),
    });
    expect(event.dispatch?.processedAt).toBeNull();
    expect(event.headers).toMatchObject({
      authorization: '[REDACTED]',
      'x-custom-secret': '[REDACTED]',
      'x-github-event': 'push',
    });
    expect(response.body.duplicate).toBe(false);
  });
  it('preserves arbitrary binary and text bodies including exact limit', async () => {
    const binary = Buffer.from([0x00, 0xff, 0x80, 0x0a]);
    const response = await post(binary, publicId, 'application/octet-stream').expect(202);
    const details = await get(`/workspaces/${workspaceId}/events/${response.body.eventId}`).expect(
      200,
    );
    expect(details.body).toMatchObject({
      bodyFormat: 'BINARY',
      bodyBase64: binary.toString('base64'),
      bodyText: null,
    });
    await post('plain text\n', publicId, 'text/plain').expect(202);
    await post(
      Buffer.alloc(MAX_WEBHOOK_BODY_BYTES, 97),
      publicId,
      'application/octet-stream',
    ).expect(202);
  });
  it('rejects invalid JSON, oversized and compressed bodies without persisting', async () => {
    const count = await db.webhookEvent.count({ where: { endpointId } });
    await post('{invalid').expect(400);
    const oversized = await post(
      Buffer.alloc(MAX_WEBHOOK_BODY_BYTES + 1),
      publicId,
      'application/octet-stream',
    ).expect(413);
    expect(oversized.body).toMatchObject({
      statusCode: 413,
      message: 'Request body is too large.',
    });
    await post(gzipSync(raw), publicId, 'application/octet-stream')
      .set('Content-Encoding', 'gzip')
      .expect(415);
    expect(await db.webhookEvent.count({ where: { endpointId } })).toBe(count);
  });
  it('requires an exact valid signature whenever a secret is configured', async () => {
    await post(raw, signedPublicId).expect(401);
    await post(raw, signedPublicId)
      .set('X-Hub-Signature-256', `sha256=${'0'.repeat(64)}`)
      .expect(401);
    await post(raw.trim(), signedPublicId).set('X-Hub-Signature-256', signature(raw)).expect(401);
    const accepted = await post(raw, signedPublicId)
      .set('X-Hub-Signature-256', signature(raw))
      .expect(202);
    const event = await db.webhookEvent.findUniqueOrThrow({
      where: { id: accepted.body.eventId as string },
    });
    expect(event.signatureVerified).toBe(true);
    expect(event.headers).toMatchObject({ 'x-hub-signature-256': '[REDACTED]' });
  });
  it('fails closed on unreadable encrypted signing secrets', async () => {
    const stored = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: signedId } });
    await db.webhookEndpoint.update({
      where: { id: signedId },
      data: { signingSecretCiphertext: 'corrupted' },
    });
    try {
      await post(raw, signedPublicId).set('X-Hub-Signature-256', signature(raw)).expect(503);
    } finally {
      await db.webhookEndpoint.update({
        where: { id: signedId },
        data: { signingSecretCiphertext: stored.signingSecretCiphertext },
      });
    }
  });
  it('deduplicates concurrent deliveries atomically and rejects conflicting reuse', async () => {
    const key = randomUUID();
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => post(raw).set('Idempotency-Key', key).expect(202)),
    );
    const ids = new Set(responses.map((response) => response.body.eventId as string));
    expect(ids.size).toBe(1);
    expect(responses.filter((response) => !response.body.duplicate)).toHaveLength(1);
    const eventId = [...ids][0]!;
    expect(await db.webhookOutbox.count({ where: { eventId } })).toBe(1);
    await post('{}').set('Idempotency-Key', key).expect(409);
    await post(raw, publicId, 'text/plain').set('Idempotency-Key', key).expect(409);
    const stored = await db.webhookEvent.findUniqueOrThrow({ where: { id: eventId } });
    expect(stored.idempotencyKeyHash).not.toBe(key);
    expect(stored.idempotencyKeyHash).toBe(createHash('sha256').update(key).digest('hex'));
  });
  it('scopes keys per endpoint and still verifies signatures for duplicate retries', async () => {
    const key = randomUUID();
    const first = await post(raw).set('Idempotency-Key', key).expect(202);
    const signed = await post(raw, signedPublicId)
      .set('Idempotency-Key', key)
      .set('X-Hub-Signature-256', signature(raw))
      .expect(202);
    expect(signed.body.eventId).not.toBe(first.body.eventId);
    await post(raw, signedPublicId).set('Idempotency-Key', key).expect(401);
    expect(
      (
        await post(raw, signedPublicId)
          .set('Idempotency-Key', key)
          .set('X-Hub-Signature-256', signature(raw))
          .expect(202)
      ).body.duplicate,
    ).toBe(true);
    await post(raw).set('Idempotency-Key', 'invalid key with spaces').expect(400);
  });
  it('treats identical unkeyed requests as distinct and rejects disabled/unknown sources', async () => {
    const first = await post(raw).expect(202);
    const second = await post(raw).expect(202);
    expect(first.body.eventId).not.toBe(second.body.eventId);
    await post(raw, 'f'.repeat(48)).expect(404);
    await db.webhookEndpoint.update({ where: { id: endpointId }, data: { isActive: false } });
    try {
      await post(raw).expect(404);
    } finally {
      await db.webhookEndpoint.update({ where: { id: endpointId }, data: { isActive: true } });
    }
    await request(app.getHttpServer())
      .post('/workspaces')
      .send({ name: 'Still protected' })
      .expect(403);
  });
  it('rolls back the event when outbox persistence fails and does not acknowledge success', async () => {
    const count = await db.webhookEvent.count({ where: { endpointId } });
    await db.$executeRawUnsafe(
      'ALTER TABLE "WebhookOutbox" ADD CONSTRAINT "test_reject_dispatch" CHECK (false) NOT VALID',
    );
    try {
      await post(raw).expect(503);
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "WebhookOutbox" DROP CONSTRAINT "test_reject_dispatch"',
      );
    }
    expect(await db.webhookEvent.count({ where: { endpointId } })).toBe(count);
  });
  it('enforces Redis endpoint and peer quotas without inserting rejected events', async () => {
    const endpointKey = `${process.env.REDIS_KEY_PREFIX}:ingest-endpoint:${createHash('sha256').update(endpointId).digest('hex')}`;
    await redis.set(endpointKey, '119', 'EX', 60);
    await post(raw).expect(202);
    const count = await db.webhookEvent.count({ where: { endpointId } });
    const limited = await post(raw).expect(429);
    expect(limited.headers['retry-after']).toBe('60');
    expect(await db.webhookEvent.count({ where: { endpointId } })).toBe(count);
    const ipKeys = await redis.keys(`${process.env.REDIS_KEY_PREFIX}:ingest-ip:*`);
    expect(ipKeys).toHaveLength(1);
    await redis.set(ipKeys[0]!, '300', 'EX', 60);
    await post(raw, signedPublicId).set('X-Hub-Signature-256', signature(raw)).expect(429);
  });
  it('paginates history, filters sources, omits bodies from lists and isolates tenants', async () => {
    const base = `/workspaces/${workspaceId}/events`;
    const first = await get(`${base}?limit=2`).expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    expect(first.body.items[0].rawBody).toBeUndefined();
    expect(first.body.items[0].headers).toBeUndefined();
    const next = await get(`${base}?limit=2&cursor=${first.body.nextCursor}`).expect(200);
    expect(next.body.items.map((row: { id: string }) => row.id)).not.toContain(
      first.body.items[0].id,
    );
    const filtered = await get(`${base}?endpointId=${signedId}`).expect(200);
    expect(filtered.body.items.length).toBeGreaterThan(0);
    expect(
      filtered.body.items.every((row: { endpointId: string }) => row.endpointId === signedId),
    ).toBe(true);
    await get(`${base}?limit=101`).expect(400);
    const eventId = first.body.items[0].id as string;
    await get(`${base}/${eventId}`).expect(200);
    await get(base, outsiderCookie).expect(404);
    await get(`/workspaces/${otherWorkspaceId}/events/${eventId}`, outsiderCookie).expect(404);
    await get(`/workspaces/${otherWorkspaceId}/events?cursor=${eventId}`, outsiderCookie).expect(
      404,
    );
    await get(
      `/workspaces/${otherWorkspaceId}/events?endpointId=${endpointId}`,
      outsiderCookie,
    ).expect(404);
    await request(app.getHttpServer()).get(base).expect(401);
  });
  it('fails closed on a Redis command failure and recovers on the next request', async () => {
    const count = await db.webhookEvent.count({ where: { endpointId } });
    const failure = jest
      .spyOn(Redis.prototype, 'eval')
      .mockRejectedValueOnce(new Error('Injected Redis outage'));
    try {
      await post(raw).expect(503);
    } finally {
      failure.mockRestore();
    }
    expect(await db.webhookEvent.count({ where: { endpointId } })).toBe(count);
    await post(raw).expect(202);
  });
  it('verifies provider-specific signatures and deduplicates GitHub and Stripe retries', async () => {
    const create = async (provider: 'STRIPE' | 'GITHUB') => {
      const id = randomUUID();
      const publicId = randomBytes(24).toString('hex');
      await db.webhookEndpoint.create({
        data: {
          id,
          publicId,
          workspaceId,
          provider,
          name: provider,
          signingSecretCiphertext: encryptSecret(
            secret,
            process.env.SECRETS_ENCRYPTION_KEY!,
            workspaceId + ':' + id,
          ),
        },
      });
      return publicId;
    };
    const github = await create('GITHUB');
    const delivery = randomUUID();
    const submit = () =>
      post(raw, github)
        .set('X-GitHub-Delivery', delivery)
        .set('X-Hub-Signature-256', signature(raw));
    await post(raw, github).set('X-Hub-Signature-256', signature(raw)).expect(400);
    await submit().expect(202);
    expect((await submit().expect(202)).body.duplicate).toBe(true);
    const stripe = await create('STRIPE');
    const body = '{ "id": "evt_test123", "type":"invoice.paid" }';
    const now = Math.floor(Date.now() / 1000);
    const signed = (stamp: number) =>
      't=' +
      stamp +
      ',v1=' +
      '0'.repeat(64) +
      ',v1=' +
      createHmac('sha256', secret)
        .update(stamp + '.' + body)
        .digest('hex');
    await post(body, stripe).set('X-Hub-Signature-256', signature(body)).expect(401);
    for (const stamp of [now - 301, now + 600])
      await post(body, stripe).set('Stripe-Signature', signed(stamp)).expect(401);
    await post(body + ' ', stripe)
      .set('Stripe-Signature', signed(now))
      .expect(401);
    const result = await post(body, stripe).set('Stripe-Signature', signed(now)).expect(202);
    const duplicate = await post(body, stripe)
      .set('Stripe-Signature', signed(now + 1))
      .set('Idempotency-Key', 'override')
      .expect(202);
    expect(duplicate.body).toEqual({ eventId: result.body.eventId, duplicate: true });
    const row = await db.webhookEvent.findUniqueOrThrow({
      where: { id: result.body.eventId as string },
    });
    expect(row.signatureVerified).toBe(true);
    expect(JSON.stringify(row.headers)).not.toContain(signed(now));
  });
  it('requires valid signatures even for legacy generic endpoints in production', async () => {
    const config = app.get(ConfigService);
    const original = config.get('NODE_ENV');
    try {
      config.set('NODE_ENV', 'production');
      await post(raw).expect(401);
      await post(raw, signedPublicId).expect(401);
      await post(raw, signedPublicId).set('X-Hub-Signature-256', signature(raw)).expect(202);
    } finally {
      config.set('NODE_ENV', original);
    }
  });
  it('documents public ingestion and authenticated event history', async () => {
    const spec = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(spec.body.paths['/ingest/{publicId}'].post.responses['202']).toBeDefined();
    expect(spec.body.paths['/workspaces/{workspaceId}/events'].get).toBeDefined();
  });
});
