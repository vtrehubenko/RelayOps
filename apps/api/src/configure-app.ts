import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { json, raw } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { HttpErrorFilter } from './common/http-error.filter';
import { isIngestionRequest, MAX_WEBHOOK_BODY_BYTES } from './ingestion/payload';

export function configureApp(app: INestApplication, webOrigin: string): void {
  app.use(cookieParser());
  app.useGlobalFilters(new HttpErrorFilter());
  app.enableCors({
    origin: webOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH'],
    allowedHeaders: ['Content-Type', 'X-RelayOps-Client'],
  });
  app.use((request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      !isIngestionRequest(request.method, request.path) &&
      (request.headers.origin !== webOrigin || request.headers['x-relayops-client'] !== 'web')
    ) {
      response.status(403).json({ statusCode: 403, message: 'Untrusted request origin.' });
      return;
    }
    next();
  });
  const rawParser = raw({ type: () => true, limit: MAX_WEBHOOK_BODY_BYTES, inflate: false });
  const jsonParser = json({ limit: '100kb' });
  app.use((request: Request, response: Response, next: NextFunction) => {
    const ingestion = isIngestionRequest(request.method, request.path);
    if (
      ingestion &&
      request.headers['content-encoding'] &&
      request.headers['content-encoding'] !== 'identity'
    ) {
      response
        .status(415)
        .json({ statusCode: 415, message: 'Compressed webhook bodies are not supported.' });
      return;
    }
    (ingestion ? rawParser : jsonParser)(request, response, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      const type = typeof error === 'object' && error !== null && 'type' in error ? error.type : '';
      const statusCode =
        type === 'entity.too.large' ? 413 : type === 'encoding.unsupported' ? 415 : 400;
      response.status(statusCode).json({
        statusCode,
        message:
          statusCode === 413
            ? 'Request body is too large.'
            : statusCode === 415
              ? 'Unsupported body encoding.'
              : 'Invalid request body.',
      });
    });
  });
  app.enableShutdownHooks();
  const config = new DocumentBuilder()
    .setTitle('RelayOps API')
    .setDescription('Reliable webhooks. Complete visibility.')
    .setVersion('0.1.0')
    .addCookieAuth('relayops_session')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
