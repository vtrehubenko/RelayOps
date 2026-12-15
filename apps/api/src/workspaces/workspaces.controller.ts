import { Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  analyticsQuerySchema,
  type AnalyticsQuery,
  workspaceSchema,
  type WorkspaceInput,
} from '@relayops/shared';
import { AnalyticsService } from './analytics.service';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { InputPipe } from '../common/input.pipe';
import { OwnerOnly, WorkspaceGuard } from './workspace.guard';
import { WorkspacesService } from './workspaces.service';
import { WorkspaceDto } from './workspace.dto';

const body = {
  schema: {
    type: 'object' as const,
    required: ['name'],
    properties: { name: { type: 'string' as const, minLength: 2, maxLength: 80 } },
  },
};

@ApiTags('workspaces')
@ApiCookieAuth()
@ApiResponse({ status: 401, description: 'Authentication required' })
@Controller('workspaces')
@UseGuards(AuthGuard)
export class WorkspacesController {
  constructor(
    private readonly workspaces: WorkspacesService,
    private readonly analytics: AnalyticsService,
  ) {}
  @Post()
  @ApiResponse({ status: 201, type: WorkspaceDto })
  @ApiBody(body)
  @ApiResponse({ status: 201, description: 'Workspace created with OWNER membership atomically' })
  create(@Req() request: AuthRequest, @Body(new InputPipe(workspaceSchema)) input: WorkspaceInput) {
    return this.workspaces.create(request.user.id, input.name);
  }
  @Get()
  @ApiResponse({ status: 200, type: [WorkspaceDto] })
  @ApiResponse({ status: 200, description: 'Only workspaces belonging to the current user' })
  list(@Req() request: AuthRequest) {
    return this.workspaces.list(request.user.id);
  }
  @Get(':workspaceId')
  @ApiResponse({ status: 200, type: WorkspaceDto })
  @UseGuards(WorkspaceGuard)
  @ApiParam({ name: 'workspaceId', format: 'uuid' })
  @ApiResponse({ status: 404, description: 'Workspace missing or user is not a member' })
  details(@Req() request: AuthRequest) {
    return request.workspace;
  }
  @Get(':workspaceId/dashboard')
  @UseGuards(WorkspaceGuard)
  @ApiParam({ name: 'workspaceId', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description:
      'Workspace totals, terminal delivery success percentage, HTTP mean duration and seven UTC days of event counts',
  })
  dashboard(@Req() request: AuthRequest) {
    return this.workspaces.dashboard(request.workspace.id);
  }
  @Get(':workspaceId/analytics')
  @UseGuards(WorkspaceGuard)
  @ApiParam({ name: 'workspaceId', format: 'uuid' })
  @ApiQuery({ name: 'from', type: String, format: 'date', description: 'First UTC day, inclusive' })
  @ApiQuery({ name: 'to', type: String, format: 'date', description: 'Last UTC day, inclusive' })
  @ApiQuery({ name: 'endpointId', required: false, type: String, format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Daily counts and rates, endpoint failures, HTTP latency and top error codes',
  })
  @ApiResponse({ status: 400, description: 'Invalid filters or more than 366 days' })
  @ApiResponse({ status: 404, description: 'Workspace or endpoint unavailable' })
  report(
    @Req() request: AuthRequest,
    @Query(new InputPipe(analyticsQuerySchema)) query: AnalyticsQuery,
  ) {
    return this.analytics.report(request.workspace.id, query);
  }
  @Patch(':workspaceId')
  @ApiResponse({ status: 200, type: WorkspaceDto })
  @UseGuards(WorkspaceGuard)
  @OwnerOnly()
  @ApiBody(body)
  @ApiParam({ name: 'workspaceId', format: 'uuid' })
  @ApiResponse({ status: 403, description: 'Owner role required' })
  rename(@Req() request: AuthRequest, @Body(new InputPipe(workspaceSchema)) input: WorkspaceInput) {
    return this.workspaces.rename(request.workspace, input.name);
  }
}
