import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Worker } from 'bullmq';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DeliveryWorkerModule } from '../src/delivery/worker.module';
import { DeliveryProcessor } from '../src/delivery/processor';
import { DeliveryQueue, DELIVERY_QUEUE, redisConnection } from '../src/delivery/queue';
import { DeliveryDispatcher } from '../src/delivery/dispatcher';
import { DeliveryRuntime } from '../src/delivery/runtime';
import { DeliveryHttpClient, type DeliveryResult } from '../src/delivery/http-client';
import { DestinationPolicy } from '../src/endpoints/destination-policy';
import { PrismaService } from '../src/database/prisma.service';
import { validateEnvironment } from '../src/config/environment';
import { configureApp } from '../src/configure-app';
import { tokenHash } from '../src/auth/auth.service';
import { httpsReceiver } from './helpers/https-receiver';

async function until(check: () => Promise<boolean>) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Delivery test did not reach its expected state');
}
describe('delivery pipeline (real PostgreSQL, Redis/BullMQ and controlled HTTPS)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let config: ConfigService;
  let queue: DeliveryQueue;
  let dispatcher: DeliveryDispatcher;
  let processor: DeliveryProcessor;
  let runtime: DeliveryRuntime;
  let receiver: Awaited<ReturnType<typeof httpsReceiver>>;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let cookie: string;
  let outsider: string;
  let runtimeStopped = false;
  const raw = '{ "event": "delivery.test", "unicode": "Привет" }\n';
  const policy = new DestinationPolicy({ addresses: async () => [] });
  beforeAll(async () => {
    const prefix = process.env.REDIS_KEY_PREFIX;
    if (
      !prefix ||
      !/^test_[a-f0-9]{32}$/.test(prefix) ||
      new URL(process.env.DATABASE_URL ?? '').searchParams.get('schema') !== prefix
    ) {
      throw new Error('Use pnpm test:integration with an isolated schema and Redis namespace.');
    }
    receiver = await httpsReceiver();
    // Test-only TLS receiver mapping; production never permits this private IP or port.
    jest
      .spyOn(policy, 'resolve')
      .mockImplementation(async (value) => ({ url: new URL(value), address: '127.0.0.1' }));
    config = new ConfigService({
      ...validateEnvironment(process.env),
      DELIVERY_ENABLED: true,
      DELIVERY_TIMEOUT_MS: 500,
    });
    const module = await Test.createTestingModule({ imports: [AppModule, DeliveryWorkerModule] })
      .overrideProvider(ConfigService)
      .useValue(config)
      .overrideProvider(DestinationPolicy)
      .useValue(policy)
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app, 'http://localhost:3000');
    await app.init();
    db = app.get(PrismaService);
    queue = app.get(DeliveryQueue);
    dispatcher = app.get(DeliveryDispatcher);
    processor = app.get(DeliveryProcessor);
    runtime = app.get(DeliveryRuntime);
    await queue.queue.waitUntilReady();
    workspaceId = (
      await db.workspace.create({ data: { name: 'Delivery tests', slug: randomUUID() } })
    ).id;
    otherWorkspaceId = (
      await db.workspace.create({ data: { name: 'Other delivery tests', slug: randomUUID() } })
    ).id;
    async function identity(id: string) {
      const token = randomBytes(32).toString('hex');
      await db.user.create({
        data: {
          email: `${randomUUID()}@example.com`,
          name: 'Reader',
          passwordHash: 'unusable-test-fixture',
          memberships: { create: { workspaceId: id, role: 'MEMBER' } },
          sessions: {
            create: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 600000) },
          },
        },
      });
      return `relayops_session=${token}`;
    }
    cookie = await identity(workspaceId);
    outsider = await identity(otherWorkspaceId);
  });
  afterEach(async () => {
    if (!queue || !db || !workspaceId) return;
    if (!runtimeStopped) await queue.queue.obliterate({ force: true }); // Isolated test queue namespace only; workers are closed by each test.
    await db.delivery.deleteMany({ where: { workspaceId } });
    await db.webhookEvent.deleteMany({ where: { workspaceId } });
    await db.destination.deleteMany({ where: { workspaceId } });
    await db.webhookEndpoint.deleteMany({ where: { workspaceId } });
    config.set('DELIVERY_ENABLED', true);
  });
  afterAll(async () => {
    await runtime?.stop();
    await app?.close();
    await receiver?.close();
    jest.restoreAllMocks();
  });
  async function source(paths = ['/ok']) {
    const endpoint = await db.webhookEndpoint.create({
      data: {
        workspaceId,
        name: 'Delivery source',
        publicId: randomBytes(24).toString('hex'),
        destinations: {
          create: paths.map((path, i) => ({
            name: `Target ${i}`,
            url: receiver.url(path),
          })),
        },
      },
      include: { destinations: true },
    });
    return endpoint;
  }
  const ingest = (publicId: string, key = randomUUID()) =>
    request(app.getHttpServer())
      .post(`/ingest/${publicId}`)
      .set('Content-Type', 'application/json')
      .set('Idempotency-Key', key)
      .set('Authorization', 'Bearer never-forward')
      .send(raw);
  async function receivedEvent(publicId: string) {
    const response = await ingest(publicId).expect(202);
    return db.webhookEvent.findUniqueOrThrow({
      where: { id: response.body.eventId as string },
      include: { deliveries: { orderBy: { destinationName: 'asc' } }, dispatch: true },
    });
  }
  function worker(process = (id: string) => processor.process(id)) {
    return new Worker<{ deliveryId: string }>(
      DELIVERY_QUEUE,
      (job) => process(job.data.deliveryId),
      { connection: redisConnection(config, true), prefix: `${processEnvPrefix()}:bull` },
    );
  }
  function processEnvPrefix() {
    return config.getOrThrow<string>('REDIS_KEY_PREFIX');
  }

  it('does not send disabled/legacy events even after delivery is enabled later', async () => {
    config.set('DELIVERY_ENABLED', false);
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    expect(event.deliveries).toHaveLength(0);
    expect(event.dispatch?.deliveryEligible).toBe(false);
    config.set('DELIVERY_ENABLED', true);
    expect(await dispatcher.dispatchOne()).toBe(false);
    expect(await queue.queue.getWaitingCount()).toBe(0);
  });
  it('atomically snapshots active targets and keeps them stable on edits or duplicate ingestion', async () => {
    const endpoint = await source(['/ok', '/error']);
    const inactive = endpoint.destinations.find((target) => target.url === receiver.url('/error'))!;
    await db.destination.update({
      where: { id: inactive.id },
      data: { isActive: false },
    });
    const key = randomUUID();
    const first = await ingest(endpoint.publicId, key).expect(202);
    const rows = await db.delivery.findMany({ where: { eventId: first.body.eventId as string } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.url).toBe(receiver.url('/ok'));
    await db.destination.update({
      where: { id: rows[0]!.destinationId },
      data: { url: receiver.url('/redirect') },
    });
    await db.destination.update({
      where: { id: inactive.id },
      data: { isActive: true },
    });
    expect((await ingest(endpoint.publicId, key).expect(202)).body.duplicate).toBe(true);
    expect(await db.delivery.count({ where: { eventId: first.body.eventId as string } })).toBe(1);
    expect((await db.delivery.findUniqueOrThrow({ where: { id: rows[0]!.id } })).url).toBe(
      receiver.url('/ok'),
    );
  });
  it('rolls back event and outbox when delivery snapshot persistence fails', async () => {
    const endpoint = await source();
    await db.$executeRawUnsafe(
      'ALTER TABLE "Delivery" ADD CONSTRAINT "test_reject_delivery" CHECK (false) NOT VALID',
    );
    try {
      await ingest(endpoint.publicId).expect(503);
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "Delivery" DROP CONSTRAINT "test_reject_delivery"');
    }
    expect(await db.webhookEvent.count({ where: { workspaceId } })).toBe(0);
  });
  it('publishes through BullMQ and records a real HTTPS attempt with exact bytes and stable IDs', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const delivery = event.deliveries[0]!;
    const consumer = worker();
    await consumer.waitUntilReady();
    try {
      await dispatcher.dispatchOne();
      await until(
        async () =>
          (await db.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).status ===
          'SUCCEEDED',
      );
      const attempt = await db.deliveryAttempt.findFirstOrThrow({
        where: { deliveryId: delivery.id },
      });
      expect(attempt).toMatchObject({
        number: 1,
        statusCode: 204,
        errorCode: null,
        retryable: false,
      });
      expect(attempt.durationMs).toBeGreaterThanOrEqual(0);
      const outgoing = receiver.received.at(-1)!;
      expect(outgoing.body.toString()).toBe(raw);
      expect(outgoing.headers['idempotency-key']).toBe(delivery.id);
      expect(outgoing.headers.authorization).toBeUndefined();
      expect(
        (await db.webhookOutbox.findUniqueOrThrow({ where: { eventId: event.id } })).processedAt,
      ).not.toBeNull();
      await queue.ensure(delivery.id);
      await processor.process(delivery.id);
      expect(await db.deliveryAttempt.count({ where: { deliveryId: delivery.id } })).toBe(1);
    } finally {
      await consumer.close();
    }
  });
  it('records HTTP and timeout failures without automatically retrying completed failures', async () => {
    const endpoint = await source(['/error', '/timeout']);
    const event = await receivedEvent(endpoint.publicId);
    for (const delivery of event.deliveries) {
      await processor.process(delivery.id);
      await processor.process(delivery.id);
    }
    const attempts = await db.deliveryAttempt.findMany({
      where: { workspaceId },
      orderBy: { startedAt: 'asc' },
    });
    expect(attempts.map((row) => row.errorCode)).toEqual(['HTTP_ERROR', 'TIMEOUT']);
    expect(attempts.every((row) => row.retryable)).toBe(true);
    expect(await db.delivery.count({ where: { workspaceId, status: 'FAILED' } })).toBe(2);
  });
  it('allows only one concurrent claim for a delivery', async () => {
    const endpoint = await source(['/slow']);
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    const before = receiver.received.length;
    await Promise.all([processor.process(id), processor.process(id)]);
    expect(receiver.received).toHaveLength(before + 1);
    expect(await db.deliveryAttempt.count({ where: { deliveryId: id } })).toBe(1);
  });
  it('recovers expired claims and records the interrupted attempt', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    await db.delivery.update({
      where: { id },
      data: {
        status: 'PROCESSING',
        claimToken: randomUUID(),
        leaseUntil: new Date(0),
        attemptCount: 1,
        attempts: { create: { number: 1, startedAt: new Date(Date.now() - 60000) } },
      },
    });
    await processor.process(id);
    const attempts = await db.deliveryAttempt.findMany({
      where: { deliveryId: id },
      orderBy: { number: 'asc' },
    });
    expect(attempts).toHaveLength(2);
    expect(attempts[0]!.errorCode).toBe('INTERRUPTED');
    expect(attempts[1]!.statusCode).toBe(204);
  });
  it('prevents a stale processor from overwriting the result of a new claim', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    let release!: (value: DeliveryResult) => void;
    let started = false;
    const http = jest
      .spyOn(app.get(DeliveryHttpClient), 'send')
      .mockImplementationOnce(() => {
        started = true;
        return new Promise((resolve) => {
          release = resolve;
        });
      })
      .mockResolvedValueOnce({ statusCode: 204, durationMs: 1, errorCode: null, retryable: false });
    try {
      const stale = processor.process(id);
      await until(async () => started);
      await db.delivery.update({ where: { id }, data: { leaseUntil: new Date(0) } });
      await processor.process(id);
      release({ statusCode: 500, durationMs: 200, errorCode: 'HTTP_ERROR', retryable: true });
      await stale;
      expect((await db.delivery.findUniqueOrThrow({ where: { id } })).status).toBe('SUCCEEDED');
      expect(
        (await db.deliveryAttempt.findFirstOrThrow({ where: { deliveryId: id, number: 1 } }))
          .errorCode,
      ).toBe('INTERRUPTED');
    } finally {
      http.mockRestore();
    }
  });
  it('recovers a crash after queue publication without losing or duplicating the job', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    const original = queue.ensure.bind(queue);
    const failure = jest.spyOn(queue, 'ensure').mockImplementationOnce(async (value) => {
      await original(value);
      throw new Error('Injected publication acknowledgement failure');
    });
    try {
      await expect(dispatcher.dispatchOne()).rejects.toThrow();
    } finally {
      failure.mockRestore();
    }
    expect(
      (await db.webhookOutbox.findUniqueOrThrow({ where: { eventId: event.id } })).processedAt,
    ).toBeNull();
    await dispatcher.dispatchOne();
    expect(await queue.queue.getWaitingCount()).toBe(1);
    expect((await queue.queue.getJob(id))?.data).toEqual({ deliveryId: id });
  });
  it('reconciles missing jobs and completed jobs whose database work is still pending', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    await db.webhookOutbox.update({
      where: { eventId: event.id },
      data: { processedAt: new Date() },
    });
    await dispatcher.reconcile();
    expect(await queue.queue.getJob(id)).toBeDefined();
    const consumer = worker(async () => {});
    await consumer.waitUntilReady();
    try {
      await until(async () => (await (await queue.queue.getJob(id))?.getState()) === 'completed');
    } finally {
      await consumer.close();
    }
    await db.delivery.update({ where: { id }, data: { queuedAt: new Date(0) } });
    await dispatcher.reconcile();
    expect(await (await queue.queue.getJob(id))?.getState()).toBe('waiting');
  });
  it('does not send to deactivated destinations or endpoints', async () => {
    const endpoint = await source(['/ok', '/ok']);
    const event = await receivedEvent(endpoint.publicId);
    const before = receiver.received.length;
    await db.destination.update({
      where: { id: event.deliveries[0]!.destinationId },
      data: { isActive: false },
    });
    await processor.process(event.deliveries[0]!.id);
    await db.webhookEndpoint.update({ where: { id: endpoint.id }, data: { isActive: false } });
    await processor.process(event.deliveries[1]!.id);
    expect(receiver.received).toHaveLength(before);
    expect(
      await db.deliveryAttempt.count({ where: { workspaceId, errorCode: 'INACTIVE_TARGET' } }),
    ).toBe(2);
  });
  it('exposes delivery history only to workspace members and never returns lease tokens', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    await processor.process(id);
    const list = await request(app.getHttpServer())
      .get(`/workspaces/${workspaceId}/events/${event.id}/deliveries`)
      .set('Cookie', cookie)
      .expect(200);
    expect(list.body.deliveryEnabled).toBe(true);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].claimToken).toBeUndefined();
    const detail = await request(app.getHttpServer())
      .get(`/workspaces/${workspaceId}/deliveries/${id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(detail.body.attempts[0].statusCode).toBe(204);
    expect(detail.body.leaseUntil).toBeUndefined();
    await request(app.getHttpServer())
      .get(`/workspaces/${workspaceId}/deliveries/${id}`)
      .set('Cookie', outsider)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/workspaces/${otherWorkspaceId}/deliveries/${id}`)
      .set('Cookie', outsider)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/workspaces/${otherWorkspaceId}/events/${event.id}/deliveries`)
      .set('Cookie', outsider)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/workspaces/${workspaceId}/deliveries/${id}`)
      .expect(401);
  });
  it('paginates stably and rejects cursors from another event', async () => {
    const endpoint = await source(['/ok', '/error', '/slow']);
    const event = await receivedEvent(endpoint.publicId);
    const otherEvent = await receivedEvent(endpoint.publicId);
    const path = `/workspaces/${workspaceId}/events/${event.id}/deliveries`;
    const first = await request(app.getHttpServer())
      .get(`${path}?limit=2`)
      .set('Cookie', cookie)
      .expect(200);
    const second = await request(app.getHttpServer())
      .get(`${path}?limit=2&cursor=${first.body.nextCursor}`)
      .set('Cookie', cookie)
      .expect(200);
    const ids = [...first.body.items, ...second.body.items].map((row: { id: string }) => row.id);
    expect(new Set(ids).size).toBe(3);
    expect(second.body.nextCursor).toBeNull();
    await request(app.getHttpServer())
      .get(`${path}?cursor=${otherEvent.deliveries[0]!.id}`)
      .set('Cookie', cookie)
      .expect(404);
    await request(app.getHttpServer()).get(`${path}?limit=101`).set('Cookie', cookie).expect(400);
  });
  it('enforces event, destination and attempt tenant ownership in database constraints', async () => {
    const endpoint = await source();
    const event = await receivedEvent(endpoint.publicId);
    const delivery = event.deliveries[0]!;
    await expect(
      db.delivery.update({ where: { id: delivery.id }, data: { workspaceId: otherWorkspaceId } }),
    ).rejects.toMatchObject({ code: 'P2003' });
    await expect(
      db.deliveryAttempt.create({
        data: {
          workspaceId: otherWorkspaceId,
          deliveryId: delivery.id,
          number: 1,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
  it('stops the real runtime gracefully after completing an active HTTPS request', async () => {
    const endpoint = await source(['/slow']);
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    const before = receiver.received.length;
    await runtime.start();
    await until(async () => receiver.received.length > before);
    await runtime.stop();
    runtimeStopped = true;
    expect((await db.delivery.findUniqueOrThrow({ where: { id } })).status).toBe('SUCCEEDED');
    const later = await receivedEvent(endpoint.publicId);
    expect(later.deliveries[0]!.status).toBe('PENDING');
  });
});
