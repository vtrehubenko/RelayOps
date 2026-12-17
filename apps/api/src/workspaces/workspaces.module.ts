import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
import { WorkspaceGuard } from './workspace.guard';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [WorkspacesController],
  providers: [WorkspacesService, WorkspaceGuard, AnalyticsService],
  exports: [WorkspacesService, WorkspaceGuard, AnalyticsService],
})
export class WorkspacesModule {}
