import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  endpointCreateSchema,
  endpointUpdateSchema,
  destinationCreateSchema,
  destinationUpdateSchema,
  type EndpointCreateInput,
  type EndpointUpdateInput,
  type DestinationCreateInput,
  type DestinationUpdateInput,
} from '@relayops/shared';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { InputPipe } from '../common/input.pipe';
import { OwnerOnly, WorkspaceGuard } from '../workspaces/workspace.guard';
import { EndpointsService } from './endpoints.service';
import { EndpointDto, DestinationDto } from './endpoint.dto';

const name = { type: 'string' as const, minLength: 2, maxLength: 80 };
const signingSecret = {
  type: 'string' as const,
  minLength: 16,
  maxLength: 256,
  writeOnly: true,
  description: 'Never returned. Omit to preserve on update; null clears the secret.',
};
const url = {
  type: 'string' as const,
  format: 'uri',
  maxLength: 2048,
  description: 'Public HTTPS on port 443; no credentials or fragment. No HTTP request is sent.',
};
const idPipe = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@ApiTags('endpoints')
@ApiCookieAuth()
@ApiParam({ name: 'workspaceId', format: 'uuid' })
@ApiResponse({ status: 400, description: 'Invalid input or unsafe destination URL' })
@ApiResponse({ status: 401, description: 'Authentication required' })
@ApiResponse({
  status: 403,
  description: 'Owner required for writes; trusted Origin and X-RelayOps-Client: web required',
})
@ApiResponse({
  status: 404,
  description: 'Resource missing or outside the authorized workspace/endpoint',
})
@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard, WorkspaceGuard)
export class EndpointsController {
  constructor(private readonly endpoints: EndpointsService) {}

  @Get('destinations')
  @ApiResponse({ status: 200, type: [DestinationDto] })
  allDestinations(@Req() req: AuthRequest) {
    return this.endpoints.listDestinations(req.workspace.id);
  }

  @Get('endpoints')
  @ApiOperation({ summary: 'List workspace endpoints' })
  @ApiResponse({ status: 200, type: [EndpointDto] })
  list(@Req() req: AuthRequest) {
    return this.endpoints.list(req.workspace.id);
  }

  @Post('endpoints')
  @OwnerOnly()
  @ApiOperation({ summary: 'Create an endpoint and reserve its stable ingestion URL' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: {
        name,
        signingSecret,
        provider: { type: 'string', enum: ['GENERIC', 'GITHUB', 'STRIPE'], default: 'GENERIC' },
      },
    },
  })
  @ApiResponse({ status: 201, type: EndpointDto })
  @ApiResponse({ status: 503, description: 'Signing secret encryption key not configured' })
  create(
    @Req() req: AuthRequest,
    @Body(new InputPipe(endpointCreateSchema)) input: EndpointCreateInput,
  ) {
    return this.endpoints.create(req.workspace.id, input);
  }

  @Get('endpoints/:endpointId')
  @ApiParam({ name: 'endpointId', format: 'uuid' })
  @ApiResponse({ status: 200, type: EndpointDto })
  details(@Req() req: AuthRequest, @Param('endpointId', idPipe) id: string) {
    return this.endpoints.details(req.workspace.id, id);
  }

  @Patch('endpoints/:endpointId')
  @OwnerOnly()
  @ApiParam({ name: 'endpointId', format: 'uuid' })
  @ApiBody({
    schema: {
      type: 'object',
      minProperties: 1,
      additionalProperties: false,
      properties: {
        name,
        isActive: { type: 'boolean' },
        signingSecret: { ...signingSecret, nullable: true },
      },
    },
  })
  @ApiResponse({ status: 200, type: EndpointDto })
  @ApiResponse({ status: 503, description: 'Signing secret encryption key not configured' })
  update(
    @Req() req: AuthRequest,
    @Param('endpointId', idPipe) id: string,
    @Body(new InputPipe(endpointUpdateSchema)) input: EndpointUpdateInput,
  ) {
    return this.endpoints.update(req.workspace.id, id, input);
  }

  @Get('endpoints/:endpointId/destinations')
  @ApiParam({ name: 'endpointId', format: 'uuid' })
  @ApiResponse({ status: 200, type: [DestinationDto] })
  listDestinations(@Req() req: AuthRequest, @Param('endpointId', idPipe) id: string) {
    return this.endpoints.listDestinations(req.workspace.id, id);
  }

  @Post('endpoints/:endpointId/destinations')
  @OwnerOnly()
  @ApiParam({ name: 'endpointId', format: 'uuid' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'url'],
      properties: { name, url },
    },
  })
  @ApiResponse({ status: 201, type: DestinationDto })
  createDestination(
    @Req() req: AuthRequest,
    @Param('endpointId', idPipe) id: string,
    @Body(new InputPipe(destinationCreateSchema)) input: DestinationCreateInput,
  ) {
    return this.endpoints.createDestination(req.workspace.id, id, input);
  }

  @Get('endpoints/:endpointId/destinations/:destinationId')
  @ApiParam({ name: 'endpointId', format: 'uuid' })
  @ApiParam({ name: 'destinationId', format: 'uuid' })
  @ApiResponse({ status: 200, type: DestinationDto })
  destination(
    @Req() req: AuthRequest,
    @Param('endpointId', idPipe) endpointId: string,
    @Param('destinationId', idPipe) id: string,
  ) {
    return this.endpoints.destination(req.workspace.id, endpointId, id);
  }

  @Patch('endpoints/:endpointId/destinations/:destinationId')
  @OwnerOnly()
  @ApiParam({ name: 'endpointId', format: 'uuid' })
  @ApiParam({ name: 'destinationId', format: 'uuid' })
  @ApiBody({
    schema: {
      type: 'object',
      minProperties: 1,
      additionalProperties: false,
      properties: { name, url, isActive: { type: 'boolean' } },
    },
  })
  @ApiResponse({ status: 200, type: DestinationDto })
  updateDestination(
    @Req() req: AuthRequest,
    @Param('endpointId', idPipe) endpointId: string,
    @Param('destinationId', idPipe) id: string,
    @Body(new InputPipe(destinationUpdateSchema)) input: DestinationUpdateInput,
  ) {
    return this.endpoints.updateDestination(req.workspace.id, endpointId, id, input);
  }
}
