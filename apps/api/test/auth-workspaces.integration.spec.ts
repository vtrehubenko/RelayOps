import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';
import { configureApp } from '../src/configure-app';
import { tokenHash } from '../src/auth/auth.service';

const origin = 'http://localhost:3000';
const password = 'Integration test passphrase 482!';
function cookie(response: request.Response): string {
  const values = response.headers['set-cookie'] as unknown as string[];
  const value = values[0]?.split(';')[0];
  if (!value) throw new Error('Session cookie missing');
  return value;
}
describe('authentication and tenant isolation (real PostgreSQL and Redis)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let redis: Redis;
  let aliceCookie: string;
  let bobCookie: string;
  let memberCookie: string;
  let aliceId: string;
  let memberId: string;
  let workspaceId: string;
  const send = (method: 'post' | 'patch', path: string, session?: string) => {
    const req = request(app.getHttpServer())
      [method](path)
      .set('Origin', origin)
      .set('X-RelayOps-Client', 'web');
    return session ? req.set('Cookie', session) : req;
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app, origin);
    await app.init();
    db = app.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST ?? 'localhost',
      port: Number(process.env.REDIS_PORT ?? 6379),
      password: process.env.REDIS_PASSWORD,
    });
    const alice = await send('post', '/auth/register')
      .send({ email: ' Alice@Example.com ', name: 'Alice', password })
      .expect(201);
    aliceId = alice.body.id as string;
    aliceCookie = cookie(alice);
    bobCookie = cookie(
      await send('post', '/auth/register')
        .send({ email: 'bob@example.com', name: 'Bob', password })
        .expect(201),
    );
    const member = await send('post', '/auth/register')
      .send({ email: 'member@example.com', name: 'Member', password })
      .expect(201);
    memberId = member.body.id as string;
    memberCookie = cookie(member);
  });
  beforeEach(async () => {
    const keys = await redis.keys(`${process.env.REDIS_KEY_PREFIX}:auth-limit:*`);
    if (keys.length) await redis.del(...keys);
  });
  afterAll(async () => {
    redis?.disconnect();
    await app?.close();
  });

  it('can close registration without invalidating existing sessions', async () => {
    const config = app.get(ConfigService);
    const original = config.get<boolean>('ALLOW_REGISTRATION');
    try {
      config.set('ALLOW_REGISTRATION', false);
      await send('post', '/auth/register')
        .send({ email: 'closed@example.com', name: 'Closed', password })
        .expect(403);
      expect(await db.user.count({ where: { email: 'closed@example.com' } })).toBe(0);
      await request(app.getHttpServer()).get('/auth/me').set('Cookie', aliceCookie).expect(200);
    } finally {
      config.set('ALLOW_REGISTRATION', original);
    }
  });
  it('normalizes email, hashes credentials, and returns only public profile fields', async () => {
    const user = await db.user.findUniqueOrThrow({ where: { id: aliceId } });
    expect(user.email).toBe('alice@example.com');
    expect(user.passwordHash).not.toContain(password);
    expect(user.passwordHash).toMatch(/^scrypt\$/);
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', aliceCookie)
      .expect(200);
    expect(Object.keys(me.body).sort()).toEqual(['email', 'id', 'name']);
    expect(me.headers['cache-control']).toBe('no-store');
    const token = aliceCookie.split('=')[1]!;
    const session = await db.session.findUniqueOrThrow({ where: { tokenHash: tokenHash(token) } });
    expect(session.tokenHash).not.toBe(token);
  });
  it('rejects duplicate normalized emails', async () => {
    await send('post', '/auth/register')
      .send({ email: 'ALICE@example.com', name: 'Other', password })
      .expect(409);
    expect(await db.user.count({ where: { email: 'alice@example.com' } })).toBe(1);
  });
  it('rejects invalid input and CSRF requests', async () => {
    await send('post', '/auth/register')
      .send({ email: 'bad', name: '', password: 'short' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'alice@example.com', password })
      .expect(403);
    await request(app.getHttpServer())
      .post('/auth/login')
      .set('Origin', 'https://evil.example')
      .set('X-RelayOps-Client', 'web')
      .send({ email: 'alice@example.com', password })
      .expect(403);
    await request(app.getHttpServer())
      .post('/auth/login')
      .set('Origin', origin)
      .send({ email: 'alice@example.com', password })
      .expect(403);
  });
  it('uses the same login error for unknown accounts and wrong passwords', async () => {
    const unknown = await send('post', '/auth/login')
      .send({ email: 'unknown@example.com', password })
      .expect(401);
    const wrong = await send('post', '/auth/login')
      .send({ email: 'alice@example.com', password: 'Wrong password 123' })
      .expect(401);
    expect(unknown.body).toEqual(wrong.body);
  });
  it('logs in, sets protected cookies, revokes on logout and rejects replay', async () => {
    const login = await send('post', '/auth/login')
      .send({ email: 'alice@example.com', password })
      .expect(200);
    const session = cookie(login);
    expect(login.headers['set-cookie']?.[0]).toContain('HttpOnly');
    expect(login.headers['set-cookie']?.[0]).toContain('SameSite=Lax');
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', session).expect(200);
    await send('post', '/auth/logout', session).expect(204);
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', session).expect(401);
    await send('post', '/auth/logout', session).expect(204);
  });
  it('rotates an existing session on login', async () => {
    const first = cookie(
      await send('post', '/auth/login').send({ email: 'alice@example.com', password }).expect(200),
    );
    const second = cookie(
      await send('post', '/auth/login', first)
        .send({ email: 'alice@example.com', password })
        .expect(200),
    );
    expect(second).not.toBe(first);
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', first).expect(401);
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', second).expect(200);
  });
  it('rejects expired, malformed, missing sessions', async () => {
    const session = cookie(
      await send('post', '/auth/login').send({ email: 'alice@example.com', password }).expect(200),
    );
    await db.session.update({
      where: { tokenHash: tokenHash(session.split('=')[1]!) },
      data: { expiresAt: new Date(0) },
    });
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', session).expect(401);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'relayops_session=bad')
      .expect(401);
    await request(app.getHttpServer()).get('/workspaces').expect(401);
  });
  it('creates a workspace and OWNER membership atomically', async () => {
    const created = await send('post', '/workspaces', aliceCookie)
      .send({ name: 'Alpha workspace' })
      .expect(201);
    workspaceId = created.body.id as string;
    expect(created.body.role).toBe('OWNER');
    const membership = await db.workspaceMember.findUniqueOrThrow({
      where: { workspaceId_userId: { workspaceId, userId: aliceId } },
    });
    expect(membership.role).toBe('OWNER');
    await expect(
      db.workspaceMember.create({ data: { workspaceId, userId: aliceId } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
  it('lists only authorized workspaces and isolates detail/update queries', async () => {
    const alice = await request(app.getHttpServer())
      .get('/workspaces')
      .set('Cookie', aliceCookie)
      .expect(200);
    expect(alice.body.map((w: { id: string }) => w.id)).toContain(workspaceId);
    const bob = await request(app.getHttpServer())
      .get('/workspaces')
      .set('Cookie', bobCookie)
      .expect(200);
    expect(bob.body).toEqual([]);
    await request(app.getHttpServer())
      .get(`/workspaces/${workspaceId}`)
      .set('Cookie', bobCookie)
      .expect(404);
    await send('patch', `/workspaces/${workspaceId}`, bobCookie)
      .send({ name: 'Stolen' })
      .expect(404);
    await request(app.getHttpServer())
      .get('/workspaces/not-an-id')
      .set('Cookie', aliceCookie)
      .expect(404);
  });
  it('allows members to read but only owners to rename, preserving slug', async () => {
    await db.workspaceMember.create({ data: { userId: memberId, workspaceId, role: 'MEMBER' } });
    const details = await request(app.getHttpServer())
      .get(`/workspaces/${workspaceId}`)
      .set('Cookie', memberCookie)
      .expect(200);
    expect(details.body.role).toBe('MEMBER');
    await send('patch', `/workspaces/${workspaceId}`, memberCookie)
      .send({ name: 'Forbidden' })
      .expect(403);
    const renamed = await send('patch', `/workspaces/${workspaceId}`, aliceCookie)
      .send({ name: 'Renamed workspace' })
      .expect(200);
    expect(renamed.body.name).toBe('Renamed workspace');
    expect(renamed.body.slug).toBe(details.body.slug);
  });
  it('enforces Redis authentication rate limits before expensive password work', async () => {
    for (let i = 0; i < 10; i++) await send('post', '/auth/login').send({}).expect(400);
    const limited = await send('post', '/auth/login').send({}).expect(429);
    expect(limited.headers['retry-after']).toBe('60');
  });
  it('preserves health and documents auth/workspaces', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    const spec = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(spec.body.paths['/auth/register']).toBeDefined();
    expect(spec.body.paths['/workspaces/{workspaceId}']).toBeDefined();
  });
});
