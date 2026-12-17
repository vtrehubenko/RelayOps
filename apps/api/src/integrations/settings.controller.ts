import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
  ServiceUnavailableException,
  NotFoundException,
  HttpCode,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags, ApiParam, ApiBody } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  keyCreateSchema,
  keyScopes,
  notificationUpdateSchema,
  type KeyCreate,
  type NotificationUpdate,
} from '@relayops/shared';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { tokenHash } from '../auth/auth.service';
import { InputPipe } from '../common/input.pipe';
import { PrismaService } from '../database/prisma.service';
import { encryptSecret } from '../endpoints/secret-cipher';
import { OwnerOnly, WorkspaceGuard } from '../workspaces/workspace.guard';

const publicKeyFields = {
  id: true,
  name: true,
  scopes: true,
  createdAt: true,
  revokedAt: true,
  expiresAt: true,
} as const;
function preferences(row: { inApp: boolean; slackVersion: string | null } | null) {
  return { inApp: row?.inApp ?? true, slackConfigured: !!row?.slackVersion };
}

@ApiTags('integration settings')
@ApiCookieAuth()
@ApiParam({ name: 'workspaceId', format: 'uuid' })
@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard, WorkspaceGuard)
@OwnerOnly()
export class IntegrationSettingsController {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}
  @Get('api-keys')
  keys(@Req() req: AuthRequest) {
    return this.db.apiKey.findMany({
      where: { workspaceId: req.workspace.id },
      select: publicKeyFields,
      orderBy: { createdAt: 'desc' },
    });
  }
  @Post('api-keys')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'scopes'],
      properties: {
        name: { type: 'string' },
        scopes: { type: 'array', items: { type: 'string', enum: [...keyScopes] } },
      },
    },
  })
  async issue(@Req() req: AuthRequest, @Body(new InputPipe(keyCreateSchema)) input: KeyCreate) {
    const token = 'ro_' + randomBytes(32).toString('hex');
    const key = await this.db.apiKey.create({
      data: {
        workspaceId: req.workspace.id,
        ...input,
        tokenHash: tokenHash(token),
        expiresAt: new Date(Date.now() + 90 * 86400000),
      },
      select: publicKeyFields,
    });
    return { ...key, token };
  }
  @Post('api-keys/:id/revoke')
  @HttpCode(204)
  async revoke(@Req() req: AuthRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.db.apiKey.updateMany({
      where: { id, workspaceId: req.workspace.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Active key not found.');
  }
  @Get('notifications')
  async settings(@Req() req: AuthRequest) {
    return preferences(
      await this.db.notificationSettings.findUnique({
        where: { workspaceId: req.workspace.id },
        select: { inApp: true, slackVersion: true },
      }),
    );
  }
  @Patch('notifications')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        inApp: { type: 'boolean' },
        slackWebhook: { type: 'string', nullable: true, writeOnly: true },
      },
    },
  })
  async update(
    @Req() req: AuthRequest,
    @Body(new InputPipe(notificationUpdateSchema)) input: NotificationUpdate,
  ) {
    const workspaceId = req.workspace.id;
    const { slackWebhook, inApp } = input;
    const key = this.config.get<string>('SECRETS_ENCRYPTION_KEY');
    if (slackWebhook && !key)
      throw new ServiceUnavailableException('Secret storage is not configured.');
    const data = {
      inApp,
      slackVersion: slackWebhook ? randomUUID() : slackWebhook,
      slackCiphertext: slackWebhook
        ? encryptSecret(slackWebhook, key!, 'slack:' + workspaceId)
        : slackWebhook,
    };
    return preferences(
      await this.db.notificationSettings.upsert({
        where: { workspaceId },
        create: { workspaceId, ...data },
        update: data,
        select: { inApp: true, slackVersion: true },
      }),
    );
  }
}
