import { LiveBusModule } from '../live/live-bus';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { EndpointsService } from './endpoints.service';
import { EndpointsController } from './endpoints.controller';
import { DestinationPolicy, PublicDnsResolver } from './destination-policy';

@Module({
  imports: [LiveBusModule, AuthModule, DatabaseModule, WorkspacesModule],
  controllers: [EndpointsController],
  providers: [EndpointsService, DestinationPolicy, PublicDnsResolver],
})
export class EndpointsModule {}
