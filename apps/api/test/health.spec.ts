import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { isHealthResponse } from '@relayops/shared';
import { HealthModule } from '../src/health/health.module';
import { configureApp } from '../src/configure-app';

describe('health HTTP endpoint', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [HealthModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app, 'http://localhost:3000');
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  it('returns the shared contract and permits the configured browser origin', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:3000')
      .expect(200);
    expect(isHealthResponse(response.body)).toBe(true);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
  it('publishes the health route in OpenAPI', async () => {
    const response = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(response.body.paths['/health'].get.responses['200']).toBeDefined();
  });
  it('only authorizes the configured browser origin and disables framing', async () => {
    const result = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://other.example')
      .expect(200);
    expect(result.headers['access-control-allow-origin']).toBeUndefined();
    expect(result.headers['x-frame-options']).toBe('DENY');
    expect(result.headers['x-powered-by']).toBeUndefined();
  });
  it('keeps production documentation private and sets strict transport security', async () => {
    const module = await Test.createTestingModule({ imports: [HealthModule] }).compile();
    const prod = module.createNestApplication({ bodyParser: false });
    configureApp(prod, 'https://app.example.com', true);
    await prod.init();
    try {
      const missing = await request(prod.getHttpServer()).get('/docs-json?key=private').expect(404);
      expect(missing.body.message).toBe('Route not found.');
      await request(prod.getHttpServer())
        .get('/health')
        .expect('Strict-Transport-Security', 'max-age=31536000');
    } finally {
      await prod.close();
    }
  });
});
