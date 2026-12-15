import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DeliveryWorkerModule } from './delivery/worker.module';
import { DeliveryRuntime } from './delivery/runtime';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(DeliveryWorkerModule);
  const runtime = app.get(DeliveryRuntime);
  let stopping: Promise<void> | undefined;
  const shutdown = () =>
    (stopping ??= (async () => {
      await runtime.stop();
      await app.close();
    })());
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
  try {
    await runtime.start();
  } catch {
    await shutdown();
    throw new Error('Worker startup failed. Check delivery and infrastructure settings.');
  }
}
void bootstrap().catch(() => {
  Logger.error('Delivery worker failed to start. Check configuration and infrastructure.');
  process.exitCode = 1;
});
