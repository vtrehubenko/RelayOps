import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import type { Environment } from './config/environment';
import type { Server } from 'node:http';
import { ReadinessService } from './health/readiness.service';
import { LiveGateway } from './live/live-gateway';
import { onShutdown, serviceLogger } from './common/operations';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    logger: serviceLogger('api'),
  });
  const config = app.get(ConfigService<Environment, true>);
  configureApp(
    app,
    config.get('WEB_ORIGIN', { infer: true }),
    config.get('NODE_ENV') === 'production',
  );
  await app.listen(config.get('PORT', { infer: true }));
  const readiness = app.get(ReadinessService);
  const server = app.getHttpServer() as Server;
  onShutdown(async () => {
    readiness.drain();
    app.get(LiveGateway).drain();
    // Let active requests finish before Nest tears down Redis and Prisma.
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await app.close();
  });
}

void bootstrap().catch(() => {
  Logger.error('API startup failed. Check configuration and preceding validation messages.');
  process.exitCode = 1;
});
