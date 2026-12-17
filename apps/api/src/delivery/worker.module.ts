import { LiveBusModule } from '../live/live-bus';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from '../config/environment';
import { DatabaseModule } from '../database/database.module';
import { DestinationPolicy, PublicDnsResolver } from '../endpoints/destination-policy';
import { DeliveryHttpClient } from './http-client';
import { DeliveryProcessor } from './processor';
import { DeliveryQueue } from './queue';
import { DeliveryDispatcher } from './dispatcher';
import { DeliveryRuntime } from './runtime';
import { SlackDispatcher } from './failure-alerts';

@Module({
  imports: [
    LiveBusModule,
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    DatabaseModule,
  ],
  providers: [
    DestinationPolicy,
    PublicDnsResolver,
    DeliveryHttpClient,
    DeliveryProcessor,
    DeliveryQueue,
    DeliveryDispatcher,
    DeliveryRuntime,
    SlackDispatcher,
  ],
})
export class DeliveryWorkerModule {}
