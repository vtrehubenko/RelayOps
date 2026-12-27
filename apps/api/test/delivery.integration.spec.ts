import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Worker } from 'bullmq';
import { WebSocket } from 'ws';
import { once } from 'node:events';
import { liveMessageSchema } from '@relayops/shared';
import { LiveBus } from '../src/live/live-bus';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DeliveryWorkerModule } from '../src/delivery/worker.module';
import { DeliveryProcessor } from '../src/delivery/processor';
import { DataRetention } from '../src/database/data-retention';
import { SlackDispatcher } from '../src/delivery/failure-alerts';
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
import { redisLink } from './helpers/redis-link';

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
  let owner: string;
  let outsider: string;
  let runtimeStopped = false;
  let liveUrl: string;
  const raw = '{ "event": "delivery.test", "unicode": "Привет" }\n';
  const policy = new DestinationPolicy(
    { addresses: async () => [] },
    new ConfigService({ DELIVERY_ALLOWED_HOSTS: [] }),
  );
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
      DELIVERY_MAX_ATTEMPTS: 2,
      DELIVERY_CONCURRENCY: 1,
    });
    const module = await Test.createTestingModule({ imports: [AppModule, DeliveryWorkerModule] })
      .overrideProvider(ConfigService)
      .useValue(config)
      .overrideProvider(DestinationPolicy)
      .useValue(policy)
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app, 'http://localhost:3000');
    await app.listen(0, '127.0.0.1');
    liveUrl = (await app.getUrl()).replace(/^http/, 'ws') + '/live/';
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
    async function identity(id: string, role: 'MEMBER' | 'OWNER' = 'MEMBER') {
      const token = randomBytes(32).toString('hex');
      await db.user.create({
        data: {
          email: `${randomUUID()}@example.com`,
          name: 'Reader',
          passwordHash: 'unusable-test-fixture',
          memberships: { create: { workspaceId: id, role } },
          sessions: {
            create: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 600000) },
          },
        },
      });
      return `relayops_session=${token}`;
    }
    cookie = await identity(workspaceId);
    owner = await identity(workspaceId, 'OWNER');
    outsider = await identity(otherWorkspaceId, 'OWNER');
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

  function subscribe(id: string, session: string, origin = 'http://localhost:3000') {
    const socket = new WebSocket(liveUrl + id, {
      origin,
      headers: { Cookie: session },
      handshakeTimeout: 3000,
    });
    const hints: unknown[] = [];
    socket.on('message', (raw) => hints.push(liveMessageSchema.parse(JSON.parse(raw.toString()))));
    return { socket, hints };
  }
  it('rejects invalid origin, missing session and cross-workspace subscriptions before upgrade', async () => {
    for (const [session, origin, code] of [
      [cookie, 'https://other.example', 403],
      ['', 'http://localhost:3000', 401],
      [outsider, 'http://localhost:3000', 403],
    ] as const) {
      const { socket } = subscribe(workspaceId, session, origin);
      await expect(once(socket, 'open')).rejects.toThrow(String(code));
    }
  });
  it('limits concurrent subscriptions per session and releases capacity on close', async () => {
    const connections = Array.from({ length: 8 }, () => subscribe(workspaceId, cookie).socket);
    try {
      await Promise.all(connections.map((socket) => once(socket, 'open')));
      const excess = subscribe(workspaceId, cookie);
      await expect(once(excess.socket, 'open')).rejects.toThrow('429');
      const other = subscribe(workspaceId, owner).socket;
      connections.push(other);
      await once(other, 'open');
      const first = connections[0]!;
      const closed = once(first, 'close');
      first.close();
      await closed;
      const replacement = subscribe(workspaceId, cookie).socket;
      connections.push(replacement);
      await once(replacement, 'open');
    } finally {
      for (const socket of connections) socket.terminate();
    }
  });
  it('streams only committed workspace changes and isolates other subscribers', async () => {
    const a = subscribe(workspaceId, cookie);
    const b = subscribe(otherWorkspaceId, outsider);
    try {
      await until(async () => a.hints.length === 1 && b.hints.length === 1);
      const endpoint = await source();
      const key = randomUUID();
      const created = await ingest(endpoint.publicId, key).expect(202);
      await until(async () => a.hints.length >= 2);
      await ingest(endpoint.publicId, key).expect(202);
      const delivery = await db.delivery.findFirstOrThrow({
        where: { eventId: created.body.eventId as string },
      });
      await processor.process(delivery.id);
      await until(async () => a.hints.length >= 3);
      expect(a.hints.slice(0, 3)).toEqual([
        { workspaceId, type: 'ready' },
        { workspaceId, type: 'event', eventId: created.body.eventId },
        { workspaceId, type: 'delivery' },
      ]);
      expect(b.hints).toEqual([{ workspaceId: otherWorkspaceId, type: 'ready' }]);
    } finally {
      a.socket.terminate();
      b.socket.terminate();
    }
  });
  it.each(['membership', 'session'])('blocks the next update after %s revocation', async (kind) => {
    const token = randomBytes(32).toString('hex');
    const user = await db.user.create({
      data: {
        email: randomUUID() + '@example.com',
        name: 'Temporary reader',
        passwordHash: 'unusable-test-fixture',
        memberships: { create: { workspaceId } },
        sessions: {
          create: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 60000) },
        },
      },
    });
    const { socket, hints } = subscribe(workspaceId, 'relayops_session=' + token);
    try {
      await until(async () => hints.length === 1);
      if (kind === 'membership')
        await db.workspaceMember.deleteMany({ where: { workspaceId, userId: user.id } });
      else await db.session.deleteMany({ where: { userId: user.id } });
      const close = once(socket, 'close');
      app.get(LiveBus).publish(workspaceId, 'delivery');
      expect((await close)[0]).toBe(4003);
      expect(hints).toEqual([{ workspaceId, type: 'ready' }]);
    } finally {
      socket.terminate();
    }
  });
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
  it('rejects excessive fan-out atomically and accepts a retry at the destination limit', async () => {
    const endpoint = await source(Array.from({ length: 51 }, (_, index) => '/target-' + index));
    const key = randomUUID();
    await ingest(endpoint.publicId, key).expect(503);
    expect(await db.webhookEvent.count({ where: { endpointId: endpoint.id } })).toBe(0);
    await db.destination.update({
      where: { id: endpoint.destinations[0]!.id },
      data: { isActive: false },
    });
    const accepted = await ingest(endpoint.publicId, key).expect(202);
    expect(accepted.body.duplicate).toBe(false);
    const duplicate = await ingest(endpoint.publicId, key).expect(202);
    expect(duplicate.body).toEqual({ eventId: accepted.body.eventId, duplicate: true });
    expect(await db.delivery.count({ where: { eventId: accepted.body.eventId as string } })).toBe(
      50,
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
  it('schedules HTTP and timeout failures and ignores duplicate jobs before the due time', async () => {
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
    expect(await db.delivery.count({ where: { workspaceId, status: 'RETRY_SCHEDULED' } })).toBe(2);
  });
  it('dead-letters exhausted retries and stops immediately on permanent errors', async () => {
    const endpoint = await source(['/error', '/redirect']);
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    await processor.process(id);
    await processor.process(event.deliveries[1]!.id);
    await db.delivery.update({ where: { id }, data: { nextAttemptAt: new Date(0) } });
    await dispatcher.reconcile();
    await Promise.all([processor.process(id), processor.process(id)]);
    await processor.process(id);
    expect(await db.delivery.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'DEAD_LETTERED',
      attemptCount: 2,
      nextAttemptAt: null,
    });
    expect(
      await db.delivery.findUniqueOrThrow({ where: { id: event.deliveries[1]!.id } }),
    ).toMatchObject({
      status: 'FAILED',
      attemptCount: 1,
    });
  });
  it('honors Retry-After and recovers via BullMQ with the same delivery key', async () => {
    const endpoint = await source(['/recover']);
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    const consumer = worker();
    try {
      await consumer.waitUntilReady();
      await dispatcher.dispatchOne();
      const current = () => db.delivery.findUniqueOrThrow({ where: { id } });
      await until(async () => (await current()).status === 'RETRY_SCHEDULED');
      const scheduled = await current();
      const first = await db.deliveryAttempt.findFirstOrThrow({ where: { deliveryId: id } });
      expect(first.statusCode).toBe(429);
      expect(
        scheduled.nextAttemptAt!.getTime() - first.finishedAt!.getTime(),
      ).toBeGreaterThanOrEqual(2000);
      await until(async () => {
        await dispatcher.reconcile();
        return (await current()).status === 'SUCCEEDED';
      });
      expect((await current()).attemptCount).toBe(2);
      expect(
        receiver.received.filter((item) => item.headers['idempotency-key'] === id),
      ).toHaveLength(2);
    } finally {
      await consumer.close();
    }
  });
  function act(
    id: string,
    action: 'replay' | 'cancel',
    attemptCount: number,
    session = owner,
    tenant = workspaceId,
  ) {
    return request(app.getHttpServer())
      .post(`/workspaces/${tenant}/deliveries/${id}/${action}`)
      .set('Cookie', session)
      .set('Origin', 'http://localhost:3000')
      .set('X-RelayOps-Client', 'web')
      .send({ attemptCount });
  }
  it('purges expired payloads once, preserves pending work and blocks replay after cleanup', async () => {
    const endpoint = await source(['/redirect']);
    const old = await receivedEvent(endpoint.publicId);
    const pending = await receivedEvent(endpoint.publicId);
    const fresh = await receivedEvent(endpoint.publicId);
    await db.webhookEvent.updateMany({
      where: { id: { in: [old.id, pending.id] } },
      data: { receivedAt: new Date(0) },
    });
    await processor.process(old.deliveries[0]!.id);
    await processor.process(fresh.deliveries[0]!.id);
    const retention = new DataRetention(db, new ConfigService({ PAYLOAD_RETENTION_DAYS: 7 }));
    await Promise.all([retention.sweep(), retention.sweep()]);
    const purged = await db.webhookEvent.findUniqueOrThrow({ where: { id: old.id } });
    expect(purged.payloadPurgedAt).toBeInstanceOf(Date);
    expect(purged.headers).toEqual({});
    expect(purged.rawBody.length).toBe(0);
    expect(purged.bodySha256).toBe(old.bodySha256);
    for (const id of [pending.id, fresh.id]) {
      const event = await db.webhookEvent.findUniqueOrThrow({ where: { id } });
      expect(event.payloadPurgedAt).toBeNull();
      expect(Buffer.from(event.rawBody).toString()).toBe(raw);
    }
    const details = await request(app.getHttpServer())
      .get('/workspaces/' + workspaceId + '/events/' + old.id)
      .set('Cookie', cookie)
      .expect(200);
    expect(details.body).toMatchObject({ headers: {}, bodyText: null, bodyBase64: null });
    const activity = await request(app.getHttpServer())
      .get('/workspaces/' + workspaceId + '/deliveries?search=' + old.id)
      .set('Cookie', cookie)
      .expect(200);
    expect(activity.body.items[0].payloadPurgedAt).toEqual(details.body.payloadPurgedAt);
    await act(old.deliveries[0]!.id, 'replay', 1).expect(409);
  });
  it('filters failures and authorizes one replay per observed failure without losing history', async () => {
    const endpoint = await source(['/redirect']);
    const event = await receivedEvent(endpoint.publicId);
    await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    await processor.process(id);
    const failed = () =>
      request(app.getHttpServer())
        .get(`/workspaces/${workspaceId}/events?failedOnly=true`)
        .set('Cookie', cookie)
        .expect(200);
    expect((await failed()).body.items).toEqual([expect.objectContaining({ id: event.id })]);
    await act(id, 'replay', 1, cookie).expect(403);
    await act(id, 'replay', 1, outsider, otherWorkspaceId).expect(404);
    await act(id, 'replay', 0).expect(409);
    config.set('DELIVERY_ENABLED', false);
    await act(id, 'replay', 1).expect(409);
    config.set('DELIVERY_ENABLED', true);
    const responses = await Promise.all([act(id, 'replay', 1), act(id, 'replay', 1)]);
    expect(responses.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((await failed()).body.items).toHaveLength(0);
    await dispatcher.reconcile();
    expect(await queue.queue.getJob(id)).toBeDefined();
    await processor.process(id);
    await act(id, 'replay', 1).expect(409);
    const attempts = await db.deliveryAttempt.findMany({
      where: { deliveryId: id },
      orderBy: { number: 'asc' },
    });
    expect(attempts.map((a) => [a.number, a.manual])).toEqual([
      [1, false],
      [2, true],
    ]);
  });
  it('cancels waiting work despite queued jobs and refuses cancellation of active requests', async () => {
    const endpoint = await source(['/ok', '/error', '/slow']);
    const event = await receivedEvent(endpoint.publicId);
    await dispatcher.dispatchOne();
    const [pending, retry, active] = event.deliveries.map((row) => row.id);
    await act(pending!, 'cancel', 0, cookie).expect(403);
    await act(pending!, 'cancel', 0).expect(204);
    await processor.process(pending!);
    await act(pending!, 'replay', 0).expect(409);
    await processor.process(retry!);
    await act(retry!, 'cancel', 1).expect(204);
    await processor.process(retry!);
    expect(
      await db.delivery.count({ where: { workspaceId, status: 'CANCELLED', nextAttemptAt: null } }),
    ).toBe(2);
    expect(await db.deliveryAttempt.count({ where: { workspaceId } })).toBe(1);
    await db.delivery.update({ where: { id: active! }, data: { status: 'PROCESSING' } });
    await act(active!, 'cancel', 0).expect(409);
  });
  it('does not exceed the budget after a crash on the last attempt', async () => {
    const event = await receivedEvent((await source()).publicId);
    const id = event.deliveries[0]!.id;
    await db.delivery.update({
      where: { id },
      data: {
        status: 'PROCESSING',
        leaseUntil: new Date(0),
        attemptCount: 1,
        maxAttempts: 1,
        attempts: { create: { number: 1 } },
      },
    });
    const before = receiver.received.length;
    await processor.process(id);
    expect(receiver.received).toHaveLength(before);
    expect(await db.delivery.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'DEAD_LETTERED',
      attemptCount: 1,
    });
    await act(id, 'replay', 1).expect(204);
    await processor.process(id);
    expect(await db.delivery.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'SUCCEEDED',
      attemptCount: 2,
    });
    await act(id, 'replay', 2).expect(409);
  });
  it('groups event, outcome and attempt dates independently within the selected UTC days', async () => {
    const endpoint = await source(['/ok', '/error', '/redirect', '/ok', '/ok', '/ok']);
    const event = await receivedEvent(endpoint.publicId);
    const first = new Date('2024-02-28T00:00:00.000Z');
    const last = new Date('2024-03-01T23:59:59.999Z');
    const outside = new Date('2024-03-02T00:00:00.000Z');
    await db.webhookEvent.update({ where: { id: event.id }, data: { receivedAt: first } });
    const [ok, fail, dead, cancel, late] = event.deliveries;
    const finish = (
      id: string,
      status: 'SUCCEEDED' | 'FAILED' | 'DEAD_LETTERED' | 'CANCELLED',
      finishedAt: Date,
    ) => db.delivery.update({ where: { id }, data: { status, finishedAt } });
    await finish(ok!.id, 'SUCCEEDED', first);
    await finish(fail!.id, 'FAILED', last);
    await finish(dead!.id, 'DEAD_LETTERED', last);
    await finish(cancel!.id, 'CANCELLED', last);
    await finish(late!.id, 'SUCCEEDED', outside);
    await db.deliveryAttempt.createMany({
      data: [
        { deliveryId: ok!.id, number: 1, statusCode: 200, durationMs: 0, finishedAt: first },
        { deliveryId: fail!.id, number: 1, statusCode: 503, durationMs: 100, finishedAt: first },
        { deliveryId: fail!.id, number: 2, statusCode: 503, durationMs: 200, finishedAt: last },
        { deliveryId: dead!.id, number: 1, statusCode: null, durationMs: 9000, finishedAt: last },
        { deliveryId: dead!.id, number: 2, statusCode: 404, durationMs: 300, finishedAt: last },
        { deliveryId: late!.id, number: 1, statusCode: 500, durationMs: 800, finishedAt: outside },
      ].map((row) => ({ ...row, workspaceId, startedAt: row.finishedAt })),
    });
    const second = await source();
    const another = await receivedEvent(second.publicId);
    await db.webhookEvent.update({ where: { id: another.id }, data: { receivedAt: last } });
    await finish(another.deliveries[0]!.id, 'SUCCEEDED', last);
    await db.deliveryAttempt.create({
      data: {
        workspaceId,
        deliveryId: another.deliveries[0]!.id,
        number: 1,
        finishedAt: last,
        statusCode: 502,
        durationMs: 900,
      },
    });
    const get = (filter = '', tenant = workspaceId, session = cookie) =>
      request(app.getHttpServer())
        .get('/workspaces/' + tenant + '/analytics?from=2024-02-28&to=2024-03-01' + filter)
        .set('Cookie', session);
    const result = await get('&endpointId=' + endpoint.id).expect(200);
    expect(result.body).toMatchObject({
      totals: { events: 1, successful: 1, failed: 2, successRate: expect.closeTo(100 / 3) },
      days: [
        { day: '2024-02-28', events: 1, successful: 1, failed: 0, successRate: 100 },
        { day: '2024-02-29', events: 0, successful: 0, failed: 0, successRate: null },
        { day: '2024-03-01', events: 0, successful: 0, failed: 2, successRate: 0 },
      ],
      endpoints: [
        {
          endpointId: endpoint.id,
          name: endpoint.name,
          failed: 2,
          successful: 1,
          failureRate: expect.closeTo(200 / 3),
        },
      ],
      latency: {
        samples: 4,
        averageMs: 150,
        p50Ms: 150,
        p95Ms: expect.closeTo(285),
        p99Ms: expect.closeTo(297),
      },
      httpErrors: [
        { statusCode: 503, count: 2 },
        { statusCode: 404, count: 1 },
      ],
    });
    const combined = await get().expect(200);
    expect(combined.body.totals).toEqual({ events: 2, successful: 2, failed: 2, successRate: 50 });
    expect(combined.body.latency.samples).toBe(5);
    expect(combined.body.endpoints[1]).toMatchObject({ endpointId: second.id, failureRate: 0 });
    expect(combined.body.httpErrors[2]).toEqual({ statusCode: 502, count: 1 });
    const isolated = await get('', otherWorkspaceId, outsider).expect(200);
    expect(isolated.body).toMatchObject({
      totals: { events: 0, successful: 0, failed: 0, successRate: null },
      endpoints: [],
      httpErrors: [],
      latency: { samples: 0, averageMs: null, p50Ms: null, p95Ms: null, p99Ms: null },
    });
    await get('&endpointId=' + endpoint.id, otherWorkspaceId, outsider).expect(404);
    await get('', workspaceId, outsider).expect(404);
    await get('', workspaceId, '').expect(401);
    await get('&endpointId=invalid').expect(400);
    await get('&workspaceId=' + otherWorkspaceId).expect(400);
    await get('&from=2024-01-01').expect(400);
  });
  it('schedules Slack only on terminal failure, retries independently and respects disconnection', async () => {
    const settings = (body: object) =>
      request(app.getHttpServer())
        .patch('/workspaces/' + workspaceId + '/notifications')
        .set('Cookie', owner)
        .set('Origin', 'http://localhost:3000')
        .set('X-RelayOps-Client', 'web')
        .send(body)
        .expect(200);
    const hook = 'https://hooks.slack.com/services/example/team/' + randomUUID();
    const dispatch = app.get(SlackDispatcher);
    const send = jest.spyOn(app.get(DeliveryHttpClient), 'send').mockResolvedValue({
      statusCode: 400,
      durationMs: 3,
      retryable: false,
      errorCode: 'HTTP_ERROR',
    });
    const publish = jest.spyOn(app.get(LiveBus), 'publish');
    try {
      await settings({ inApp: false, slackWebhook: hook });
      const endpoint = await source(['/first', '/second', '/third']);
      const event = await receivedEvent(endpoint.publicId);
      const [a, b, c] = event.deliveries;
      send.mockResolvedValueOnce({
        statusCode: 503,
        durationMs: 3,
        retryable: true,
        errorCode: 'HTTP_ERROR',
      });
      await processor.process(a!.id);
      expect(await db.slackAlert.count({ where: { workspaceId } })).toBe(0);
      await processor.process(b!.id);
      await processor.process(b!.id);
      expect(publish).not.toHaveBeenCalledWith(workspaceId, 'failure', event.id);
      expect(await db.slackAlert.count({ where: { workspaceId } })).toBe(1);
      send.mockClear();
      send.mockResolvedValueOnce({
        statusCode: 429,
        durationMs: 1,
        retryable: true,
        errorCode: 'HTTP_ERROR',
      });
      await Promise.all([dispatch.dispatchOne(), dispatch.dispatchOne()]);
      expect(send).toHaveBeenCalledTimes(1);
      const payload = send.mock.calls[0]![0];
      expect(payload.url).toBe(hook);
      expect(payload.body.toString()).toContain(b!.id);
      expect(payload.body.toString()).not.toContain('delivery.test');
      expect(payload.body.toString()).not.toContain(hook);
      const entry = await db.slackAlert.findFirstOrThrow({ where: { workspaceId } });
      expect(entry.tries).toBe(1);
      expect(entry.dueAt!.getTime()).toBeGreaterThan(Date.now());
      await db.slackAlert.update({ where: { id: entry.id }, data: { dueAt: new Date(0) } });
      send.mockResolvedValueOnce({
        statusCode: 200,
        durationMs: 1,
        retryable: false,
        errorCode: null,
      });
      await dispatch.dispatchOne();
      expect(
        (await db.slackAlert.findUniqueOrThrow({ where: { id: entry.id } })).sentAt,
      ).not.toBeNull();
      await settings({ inApp: true });
      await processor.process(c!.id);
      expect(publish).toHaveBeenCalledWith(workspaceId, 'failure', event.id);
      await settings({ slackWebhook: null });
      send.mockClear();
      await dispatch.dispatchOne();
      expect(send).not.toHaveBeenCalled();
      expect(await db.delivery.count({ where: { workspaceId, status: 'FAILED' } })).toBe(2);
    } finally {
      send.mockRestore();
      publish.mockRestore();
      await db.notificationSettings.deleteMany({ where: { workspaceId } });
    }
  });
  it('computes workspace totals, filters activity and isolates related directories', async () => {
    const get = (path: string, session = cookie, tenant = workspaceId) =>
      request(app.getHttpServer()).get(`/workspaces/${tenant}/${path}`).set('Cookie', session);
    const blank = await get('dashboard').expect(200);
    expect(blank.body).toMatchObject({
      receivedEvents: 0,
      successRate: null,
      averageResponseMs: null,
    });
    const endpoint = await source(['/ok', '/redirect', '/error', '/ok']);
    const event = await receivedEvent(endpoint.publicId);
    const [success, permanent, retry, cancelled] = event.deliveries;
    await processor.process(success!.id);
    await processor.process(permanent!.id);
    await processor.process(retry!.id);
    await act(cancelled!.id, 'cancel', 0).expect(204);
    const report = await get('dashboard').expect(200);
    expect(report.body).toMatchObject({
      receivedEvents: 1,
      successfulDeliveries: 1,
      failedDeliveries: 1,
      successRate: 50,
      activeEndpoints: 1,
      pendingJobs: 1,
      averageResponseMs: expect.any(Number),
    });
    expect(report.body.traffic).toHaveLength(7);
    expect(report.body.traffic).toContainEqual({
      day: event.receivedAt.toISOString().slice(0, 10),
      count: 1,
    });
    expect((await get('destinations').expect(200)).body).toHaveLength(4);
    expect((await get('deliveries?filter=failed&search=target').expect(200)).body.items).toEqual([
      expect.objectContaining({ id: permanent!.id }),
    ]);
    expect((await get('deliveries?filter=pending').expect(200)).body.items).toEqual([
      expect.objectContaining({ id: retry!.id }),
    ]);
    const first = await get('deliveries?order=asc&limit=2').expect(200);
    const last = await get('deliveries?order=asc&limit=2&cursor=' + first.body.nextCursor).expect(
      200,
    );
    expect(
      new Set([...first.body.items, ...last.body.items].map((row: { id: string }) => row.id)).size,
    ).toBe(4);
    await get('deliveries?order=invalid').expect(400);
    await receivedEvent(endpoint.publicId);
    expect((await get('events?search=' + event.id).expect(200)).body.items).toHaveLength(1);
    expect((await get('events?order=asc&limit=1&search=source').expect(200)).body.items[0].id).toBe(
      event.id,
    );
    for (const resource of ['dashboard', 'deliveries', 'destinations'])
      await get(resource, outsider).expect(404);
    expect(
      (await get('dashboard', outsider, otherWorkspaceId).expect(200)).body.receivedEvents,
    ).toBe(0);
    expect((await get('deliveries', outsider, otherWorkspaceId).expect(200)).body.items).toEqual(
      [],
    );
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
  it('releases the outbox lease after a lost Redis connection and publishes once on recovery', async () => {
    const event = await receivedEvent((await source()).publicId);
    const id = event.deliveries[0]!.id;
    const link = await redisLink(
      config.getOrThrow<string>('REDIS_HOST'),
      config.getOrThrow<number>('REDIS_PORT'),
    );
    const publisher = new DeliveryQueue(
      db,
      new ConfigService({
        ...validateEnvironment(process.env),
        REDIS_HOST: '127.0.0.1',
        REDIS_PORT: link.port,
      }),
    );
    const isolated = new DeliveryDispatcher(app.get(LiveBus), db, publisher);
    try {
      await publisher.queue.waitUntilReady();
      const client = await publisher.queue.client;
      link.interrupt();
      await until(async () => client.status !== 'ready');
      await expect(isolated.dispatchOne()).rejects.toThrow();
      expect(
        await db.webhookOutbox.findUniqueOrThrow({ where: { eventId: event.id } }),
      ).toMatchObject({
        processedAt: null,
        lockedUntil: null,
        lockToken: null,
      });
      expect(await queue.queue.getJob(id)).toBeUndefined();
      expect(await db.delivery.findUniqueOrThrow({ where: { id } })).toMatchObject({
        queuedAt: null,
        status: 'PENDING',
        attemptCount: 0,
      });
      link.restore();
      await until(async () => client.status === 'ready');
      expect(await isolated.dispatchOne()).toBe(true);
      expect(await isolated.dispatchOne()).toBe(false);
      expect(await queue.queue.getWaitingCount()).toBe(1);
      expect((await queue.queue.getJob(id))?.data).toEqual({ deliveryId: id });
    } finally {
      link.restore();
      await publisher.close();
      await link.close();
    }
  });
  it('resumes an HTTP 500 retry in a fresh worker with the original payload and key', async () => {
    const event = await receivedEvent((await source(['/restart'])).publicId);
    const id = event.deliveries[0]!.id;
    async function runUntil(status: 'RETRY_SCHEDULED' | 'SUCCEEDED') {
      const context = await Test.createTestingModule({ imports: [DeliveryWorkerModule] })
        .overrideProvider(ConfigService)
        .useValue(config)
        .overrideProvider(DestinationPolicy)
        .useValue(policy)
        .compile();
      const instance = context.get(DeliveryRuntime);
      try {
        await context.init();
        await instance.start();
        await until(
          async () => (await db.delivery.findUniqueOrThrow({ where: { id } })).status === status,
        );
      } finally {
        await instance.stop();
        await context.close();
      }
    }
    await runUntil('RETRY_SCHEDULED');
    const pending = await db.delivery.findUniqueOrThrow({ where: { id } });
    expect(pending.attemptCount).toBe(1);
    expect(pending.nextAttemptAt).toBeInstanceOf(Date);
    await runUntil('SUCCEEDED');
    const attempts = await db.deliveryAttempt.findMany({
      where: { deliveryId: id },
      orderBy: { number: 'asc' },
    });
    expect(attempts.map((row) => row.statusCode)).toEqual([500, 204]);
    expect(attempts[1]!.startedAt.getTime()).toBeGreaterThanOrEqual(
      pending.nextAttemptAt!.getTime(),
    );
    const requests = receiver.received.filter((item) => item.path === '/restart');
    expect(requests.map((item) => item.headers['idempotency-key'])).toEqual([id, id]);
    expect(requests.map((item) => item.body.toString())).toEqual([raw, raw]);
  });
  it('stops the real runtime gracefully after completing an active HTTPS request', async () => {
    const endpoint = await source(['/slow']);
    const event = await receivedEvent(endpoint.publicId);
    const id = event.deliveries[0]!.id;
    const before = receiver.received.length;
    expect(await runtime.ready()).toBe(false);
    await runtime.start();
    await until(() => runtime.ready());
    await until(async () => receiver.received.length > before);
    await runtime.stop();
    expect(await runtime.ready()).toBe(false);
    runtimeStopped = true;
    expect((await db.delivery.findUniqueOrThrow({ where: { id } })).status).toBe('SUCCEEDED');
    const later = await receivedEvent(endpoint.publicId);
    expect(later.deliveries[0]!.status).toBe('PENDING');
  });
});
