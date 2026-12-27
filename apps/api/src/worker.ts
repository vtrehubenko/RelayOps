import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DeliveryWorkerModule } from './delivery/worker.module';
import { DeliveryRuntime } from './delivery/runtime';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { onShutdown, serviceLogger } from './common/operations';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(DeliveryWorkerModule, {
    logger: serviceLogger('worker'),
  });
  const runtime = app.get(DeliveryRuntime);
  const probe = createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/ready') {
      response.writeHead(404).end();
      return;
    }
    void runtime
      .ready()
      .catch(() => false)
      .then((ok) => response.writeHead(ok ? 200 : 503).end());
  });
  let stopping: Promise<void> | undefined;
  const shutdown = () =>
    (stopping ??= (async () => {
      probe.close();
      await runtime.stop();
      await app.close();
    })());
  onShutdown(shutdown);
  try {
    probe.listen(3002, '127.0.0.1');
    await once(probe, 'listening');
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
