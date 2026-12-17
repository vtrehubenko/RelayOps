import { LiveBus } from '../live/live-bus';
import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBody, ApiCookieAuth, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { deliveryActionSchema, type DeliveryActionInput } from '@relayops/shared';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { InputPipe } from '../common/input.pipe';
import { PrismaService } from '../database/prisma.service';
import { OwnerOnly, WorkspaceGuard } from '../workspaces/workspace.guard';

const idPipe = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
const inputPipe = new InputPipe(deliveryActionSchema);
const expected = ApiBody({
  schema: {
    type: 'object',
    required: ['attemptCount'],
    additionalProperties: false,
    properties: {
      attemptCount: {
        type: 'integer',
        minimum: 0,
        description: 'Total attempts observed before this action',
      },
    },
  },
});

@ApiTags('deliveries')
@ApiCookieAuth()
@ApiParam({ name: 'workspaceId', format: 'uuid' })
@ApiParam({ name: 'deliveryId', format: 'uuid' })
@ApiResponse({ status: 204, description: 'Delivery state updated' })
@ApiResponse({ status: 403, description: 'Workspace owner and trusted origin required' })
@ApiResponse({ status: 404, description: 'Delivery not found in workspace' })
@ApiResponse({ status: 409, description: 'Stale or ineligible delivery' })
@Controller('workspaces/:workspaceId/deliveries/:deliveryId')
@UseGuards(AuthGuard, WorkspaceGuard)
@OwnerOnly()
export class DeliveryActionsController {
  constructor(
    private readonly live: LiveBus,
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}

  @Post('replay')
  @HttpCode(204)
  @expected
  async replay(
    @Req() req: AuthRequest,
    @Param('deliveryId', idPipe) id: string,
    @Body(inputPipe) input: DeliveryActionInput,
  ) {
    if (!this.config.get<boolean>('DELIVERY_ENABLED'))
      throw new ConflictException('Delivery is disabled.');
    const workspaceId = req.workspace.id;
    const updated = await this.db.$transaction(async (tx) => {
      // Serialize replay with retention. Only lock the authorized parent event.
      await tx.$queryRaw`SELECT e.id FROM "WebhookEvent" e JOIN "Delivery" d
        ON e.id=d."eventId" AND e."workspaceId"=d."workspaceId"
        WHERE d.id=${id}::uuid AND d."workspaceId"=${workspaceId}::uuid FOR UPDATE OF e`;
      return tx.delivery.updateMany({
        where: {
          workspaceId,
          id,
          attemptCount: input.attemptCount,
          status: { in: ['FAILED', 'DEAD_LETTERED'] },
          destination: { isActive: true },
          event: {
            endpoint: { isActive: true },
            payloadPurgedAt: null,
            signatureVerified: this.config.get('NODE_ENV') === 'production' ? true : undefined,
          },
        },
        data: {
          status: 'PENDING',
          replayOffset: input.attemptCount,
          maxAttempts: this.config.getOrThrow<number>('DELIVERY_MAX_ATTEMPTS'),
          queuedAt: null,
          startedAt: null,
          finishedAt: null,
          nextAttemptAt: null,
        },
      });
    });
    if (!updated.count) await this.reject(workspaceId, id);
    this.live.publish(workspaceId, 'delivery');
  }

  @Post('cancel')
  @HttpCode(204)
  @expected
  async cancel(
    @Req() req: AuthRequest,
    @Param('deliveryId', idPipe) id: string,
    @Body(inputPipe) input: DeliveryActionInput,
  ) {
    const workspaceId = req.workspace.id;
    const updated = await this.db.delivery.updateMany({
      where: {
        workspaceId,
        id,
        attemptCount: input.attemptCount,
        status: { in: ['PENDING', 'RETRY_SCHEDULED'] },
      },
      data: { status: 'CANCELLED', finishedAt: new Date(), nextAttemptAt: null, queuedAt: null },
    });
    if (!updated.count) await this.reject(workspaceId, id);
    this.live.publish(workspaceId, 'delivery');
  }

  private async reject(workspaceId: string, id: string): Promise<never> {
    if (!(await this.db.delivery.count({ where: { workspaceId, id } })))
      throw new NotFoundException('Delivery not found.');
    throw new ConflictException(
      'Delivery changed or is not eligible. Refresh and check the target.',
    );
  }
}
