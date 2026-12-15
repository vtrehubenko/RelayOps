import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { deliveryListQuerySchema, type DeliveryListQuery } from '@relayops/shared';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { WorkspaceGuard } from '../workspaces/workspace.guard';
import { InputPipe } from '../common/input.pipe';
import { DeliveryReadService } from './read.service';
import { DeliveryActivityDto, DeliveryPageDto, DeliveryDetailsDto } from './read.dto';
import { activityQuerySchema, type ActivityQuery } from '@relayops/shared';

@ApiTags('deliveries')
@ApiCookieAuth()
@ApiParam({ name: 'workspaceId', format: 'uuid' })
@ApiResponse({ status: 401, description: 'Authentication required' })
@ApiResponse({ status: 404, description: 'Resource missing or outside the workspace' })
@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard, WorkspaceGuard)
export class DeliveryReadController {
  constructor(private readonly deliveries: DeliveryReadService) {}
  @Get('deliveries')
  @ApiQuery({ name: 'filter', required: false, enum: ['failed', 'pending', 'successful'] })
  @ApiQuery({
    name: 'search',
    required: false,
    description: 'Destination name, event ID or delivery ID',
  })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  @ApiQuery({ name: 'cursor', required: false, format: 'uuid' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, type: DeliveryActivityDto })
  activity(
    @Req() req: AuthRequest,
    @Query(new InputPipe(activityQuerySchema)) input: ActivityQuery,
  ) {
    return this.deliveries.activity(req.workspace.id, input);
  }
  @Get('events/:eventId/deliveries')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiQuery({ name: 'cursor', required: false, format: 'uuid' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1–100; default 25' })
  @ApiResponse({ status: 200, type: DeliveryPageDto })
  list(
    @Req() req: AuthRequest,
    @Param('eventId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Query(new InputPipe(deliveryListQuerySchema)) input: DeliveryListQuery,
  ) {
    return this.deliveries.list(req.workspace.id, id, input);
  }
  @Get('deliveries/:deliveryId')
  @ApiParam({ name: 'deliveryId', format: 'uuid' })
  @ApiResponse({ status: 200, type: DeliveryDetailsDto })
  details(
    @Req() req: AuthRequest,
    @Param('deliveryId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
  ) {
    return this.deliveries.details(req.workspace.id, id);
  }
}
