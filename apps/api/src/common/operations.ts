import { ConsoleLogger, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export function serviceLogger(service: 'api' | 'worker') {
  return new ConsoleLogger({ json: true, colors: false, context: service });
}

export function logRequest(request: Request, response: Response, next: NextFunction) {
  const requestId = randomUUID();
  const started = performance.now();
  response.setHeader('X-Request-Id', requestId);
  response.once('close', () => {
    // Only the router template is safe to log. A raw URL can contain a webhook secret.
    const route = request.route as { path?: unknown } | undefined;
    const status = response.writableFinished ? response.statusCode : 499;
    if (status === 200 && (route?.path === '/health' || route?.path === '/health/ready')) return;
    Logger.log(
      {
        event: 'http.request',
        requestId,
        method: request.method,
        route: typeof route?.path === 'string' ? route.path : 'unmatched',
        status,
        durationMs: Math.round(performance.now() - started),
      },
      'api',
    );
  });
  next();
}

export function onShutdown(close: () => Promise<void>) {
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    Logger.log({ event: 'shutdown.started' });
    const deadline = setTimeout(() => {
      Logger.error({ event: 'shutdown.timeout' });
      process.exit(1);
    }, 45000);
    deadline.unref();
    void close()
      .then(() => Logger.log({ event: 'shutdown.complete' }))
      .catch(() => {
        Logger.error({ event: 'shutdown.failed' });
        process.exitCode = 1;
      });
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
