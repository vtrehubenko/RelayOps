import { LiveBusModule } from '../live/live-bus';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { RateLimitModule } from '../common/rate-limit.module';
import { IngestionController } from './ingestion.controller';
import { IngestionService } from './ingestion.service';
import { IngestionGuard } from './ingestion.guard';
import { EventsService } from '../events/events.service';
import { EventsController } from '../events/events.controller';
import { DeliveryReadController } from '../delivery/read.controller';
import { DeliveryReadService } from '../delivery/read.service';
import { DeliveryActionsController } from '../delivery/actions.controller';
import { IntegrationSettingsController } from '../integrations/settings.controller';
import { ReportsController } from '../integrations/reports.controller';
import { ApiKeyGuard } from '../integrations/api-key.guard';

@Module({
  imports: [LiveBusModule, DatabaseModule, AuthModule, WorkspacesModule, RateLimitModule],
  controllers: [
    IngestionController,
    EventsController,
    DeliveryReadController,
    DeliveryActionsController,
    ReportsController,
    IntegrationSettingsController,
  ],
  providers: [IngestionService, IngestionGuard, EventsService, DeliveryReadService, ApiKeyGuard],
})
export class IngestionModule {}
