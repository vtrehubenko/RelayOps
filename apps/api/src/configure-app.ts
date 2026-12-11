import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function configureApp(app: INestApplication, webOrigin: string): void {
  app.enableCors({ origin: webOrigin, methods: ['GET'] });
  app.enableShutdownHooks();
  const config = new DocumentBuilder()
    .setTitle('RelayOps API')
    .setDescription('Reliable webhooks. Complete visibility.')
    .setVersion('0.1.0')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
