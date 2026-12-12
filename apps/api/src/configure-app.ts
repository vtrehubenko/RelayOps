import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { HttpErrorFilter } from './common/http-error.filter';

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
      (request.headers.origin !== webOrigin || request.headers['x-relayops-client'] !== 'web')
    ) {
      response.status(403).json({ statusCode: 403, message: 'Untrusted request origin.' });
      return;
    }
    next();
  });
  app.enableShutdownHooks();
  const config = new DocumentBuilder()
    .setTitle('RelayOps API')
    .setDescription('Reliable webhooks. Complete visibility.')
    .setVersion('0.1.0')
    .addCookieAuth('relayops_session')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
