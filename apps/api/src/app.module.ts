import { LiveGateway } from './live/live-gateway';
import { DataRetention } from './database/data-retention';
import { LiveBusModule } from './live/live-bus';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { validateEnvironment, type Environment } from './config/environment';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { EndpointsModule } from './endpoints/endpoints.module';
import { IngestionModule } from './ingestion/ingestion.module';

@Module({
  providers: [LiveGateway, DataRetention],
  imports: [
    LiveBusModule,
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => ({
        connection: {
          host: config.get('REDIS_HOST', { infer: true }),
          port: config.get('REDIS_PORT', { infer: true }),
          password: config.get('REDIS_PASSWORD', { infer: true }),
        },
      }),
    }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    WorkspacesModule,
    EndpointsModule,
    IngestionModule,
  ],
})
export class AppModule {}
