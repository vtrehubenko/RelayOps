import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation, ApiParam, ApiQuery } from '@nestjs/swagger';
import {
  eventListQuerySchema,
  type EventListQuery,
  activityQuerySchema,
  type ActivityQuery,
  analyticsQuerySchema,
  type AnalyticsQuery,
} from '@relayops/shared';
import { EventsService } from '../events/events.service';
import { DeliveryReadService } from '../delivery/read.service';
import { AnalyticsService } from '../workspaces/analytics.service';
import { InputPipe } from '../common/input.pipe';
import { Scope, ApiKeyGuard } from './api-key.guard';

@ApiTags('integration reports')
@ApiBearerAuth()
@ApiParam({ name: 'workspaceId', format: 'uuid' })
@Controller('v1/workspaces/:workspaceId')
@UseGuards(ApiKeyGuard)
export class ReportsController {
  constructor(
    private readonly events: EventsService,
    private readonly deliveries: DeliveryReadService,
    private readonly analytics: AnalyticsService,
  ) {}
  @Get('events')
  @Scope('events:read')
  @ApiOperation({ summary: 'Event metadata (events:read)' })
  list(
    @Param('workspaceId') id: string,
    @Query(new InputPipe(eventListQuerySchema)) query: EventListQuery,
  ) {
    return this.events.list(id, query);
  }
  @Get('deliveries')
  @Scope('deliveries:read')
  @ApiOperation({ summary: 'Delivery activity without target URLs (deliveries:read)' })
  async activity(
    @Param('workspaceId') id: string,
    @Query(new InputPipe(activityQuerySchema)) query: ActivityQuery,
  ) {
    const page = await this.deliveries.activity(id, query);
    return {
      nextCursor: page.nextCursor,
      items: page.items.map(
        ({
          id,
          eventId,
          destinationId,
          destinationName,
          status,
          attemptCount,
          createdAt,
          finishedAt,
        }) => ({
          id,
          eventId,
          destinationId,
          destinationName,
          status,
          attemptCount,
          createdAt,
          finishedAt,
        }),
      ),
    };
  }
  @Get('analytics')
  @Scope('analytics:read')
  @ApiOperation({ summary: 'UTC report (analytics:read)' })
  @ApiQuery({ name: 'from', format: 'date' })
  @ApiQuery({ name: 'to', format: 'date' })
  @ApiQuery({ name: 'endpointId', format: 'uuid', required: false })
  report(
    @Param('workspaceId') id: string,
    @Query(new InputPipe(analyticsQuerySchema)) query: AnalyticsQuery,
  ) {
    return this.analytics.report(id, query);
  }
}
