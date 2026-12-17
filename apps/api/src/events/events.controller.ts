import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiParam,
  ApiProperty,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  eventListQuerySchema,
  type EventListQuery,
  type EventSummary,
  type EventDetails,
  type WebhookBodyFormat,
} from '@relayops/shared';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { WorkspaceGuard } from '../workspaces/workspace.guard';
import { InputPipe } from '../common/input.pipe';
import { EventsService } from './events.service';

class EventSummaryDto implements EventSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) endpointId!: string;
  @ApiProperty() endpointName!: string;
  @ApiProperty({ format: 'date-time' }) receivedAt!: string;
  @ApiProperty() contentType!: string;
  @ApiProperty({ enum: ['JSON', 'TEXT', 'BINARY'] }) bodyFormat!: WebhookBodyFormat;
  @ApiProperty() bodySize!: number;
  @ApiProperty() signatureVerified!: boolean;
  @ApiProperty() hasIdempotencyKey!: boolean;
}
class EventPageDto {
  @ApiProperty({ type: [EventSummaryDto] }) items!: EventSummaryDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
class EventDetailsDto extends EventSummaryDto implements EventDetails {
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) headers!: Record<
    string,
    string
  >;
  @ApiProperty() bodySha256!: string;
  @ApiProperty({ type: String, nullable: true }) bodyText!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) payloadPurgedAt!:
    string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Original bytes, base64 encoded until purged',
  })
  bodyBase64!: string | null;
}
@ApiTags('events')
@ApiCookieAuth()
@ApiParam({ name: 'workspaceId', format: 'uuid' })
@ApiResponse({ status: 401, description: 'Authentication required' })
@ApiResponse({ status: 404, description: 'Workspace, endpoint or event not accessible' })
@Controller('workspaces/:workspaceId/events')
@UseGuards(AuthGuard, WorkspaceGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}
  @Get()
  @ApiQuery({ name: 'endpointId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  @ApiQuery({ name: 'search', required: false, description: 'Endpoint name or full event ID' })
  @ApiQuery({
    name: 'failedOnly',
    required: false,
    enum: ['true'],
    description: 'Events with failed or dead-lettered deliveries',
  })
  @ApiQuery({ name: 'cursor', required: false, format: 'uuid' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1–100; default 25' })
  @ApiResponse({ status: 200, type: EventPageDto })
  @ApiResponse({ status: 400, description: 'Invalid pagination or filter' })
  list(@Req() req: AuthRequest, @Query(new InputPipe(eventListQuerySchema)) input: EventListQuery) {
    return this.events.list(req.workspace.id, input);
  }
  @Get(':eventId')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiResponse({ status: 200, type: EventDetailsDto })
  details(
    @Req() req: AuthRequest,
    @Param('eventId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
  ) {
    return this.events.details(req.workspace.id, id);
  }
}
