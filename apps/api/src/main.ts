import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import type { Environment } from './config/environment';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const config = app.get(ConfigService<Environment, true>);
  configureApp(
    app,
    config.get('WEB_ORIGIN', { infer: true }),
    config.get('NODE_ENV') === 'production',
  );
  await app.listen(config.get('PORT', { infer: true }));
}

void bootstrap().catch(() => {
  Logger.error('API startup failed. Check configuration and preceding validation messages.');
  process.exitCode = 1;
});
