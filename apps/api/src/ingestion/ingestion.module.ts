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

@Module({
  imports: [DatabaseModule, AuthModule, WorkspacesModule, RateLimitModule],
  controllers: [IngestionController, EventsController],
  providers: [IngestionService, IngestionGuard, EventsService],
})
export class IngestionModule {}
