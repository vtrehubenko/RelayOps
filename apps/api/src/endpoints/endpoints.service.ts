import { LiveBus } from '../live/live-bus';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'node:crypto';
import type { WebhookEndpoint, Destination } from '@prisma/client';
import type {
  EndpointCreateInput,
  EndpointUpdateInput,
  EndpointSummary,
  DestinationCreateInput,
  DestinationUpdateInput,
  DestinationSummary,
} from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';
import { DestinationPolicy } from './destination-policy';
import { encryptSecret } from './secret-cipher';

@Injectable()
export class EndpointsService {
  constructor(
    private readonly live: LiveBus,
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly policy: DestinationPolicy,
  ) {}
  private publicEndpoint(row: WebhookEndpoint): EndpointSummary {
    return {
      provider: row.provider,
      id: row.id,
      workspaceId: row.workspaceId,
      name: row.name,
      ingestionUrl: `${this.config.getOrThrow<string>('WEBHOOK_INGESTION_ORIGIN')}/ingest/${row.publicId}`,
      isActive: row.isActive,
      hasSigningSecret: row.signingSecretCiphertext !== null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  private publicDestination(row: Destination): DestinationSummary {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      endpointId: row.endpointId,
      name: row.name,
      url: row.url,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  private secret(value: string | null | undefined, workspaceId: string, endpointId: string) {
    if (value === undefined || value === null) return value;
    const key = this.config.get<string>('SECRETS_ENCRYPTION_KEY');
    if (!key) throw new ServiceUnavailableException('Signing secret storage is not configured.');
    return encryptSecret(value, key, `${workspaceId}:${endpointId}`);
  }
  async create(workspaceId: string, input: EndpointCreateInput) {
    if (this.config.get('NODE_ENV') === 'production' && !input.signingSecret)
      throw new BadRequestException('Production endpoints require a signing secret.');
    const id = randomUUID();
    const row = await this.db.webhookEndpoint.create({
      data: {
        id,
        workspaceId,
        name: input.name,
        publicId: randomBytes(24).toString('hex'),
        provider: input.provider,
        signingSecretCiphertext: this.secret(input.signingSecret, workspaceId, id),
      },
    });
    this.live.publish(workspaceId, 'configuration');
    return this.publicEndpoint(row);
  }
  async list(workspaceId: string) {
    const rows = await this.db.webhookEndpoint.findMany({
      where: { workspaceId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => this.publicEndpoint(row));
  }
  async details(workspaceId: string, id: string) {
    const row = await this.db.webhookEndpoint.findFirst({ where: { workspaceId, id } });
    if (!row) throw new NotFoundException('Endpoint not found.');
    return this.publicEndpoint(row);
  }
  async update(workspaceId: string, id: string, input: EndpointUpdateInput) {
    const endpoint = await this.details(workspaceId, id);
    if (
      (endpoint.provider !== 'GENERIC' || this.config.get('NODE_ENV') === 'production') &&
      input.signingSecret === null
    )
      throw new BadRequestException('Provider endpoints require a signing secret.');
    const row = await this.db.webhookEndpoint.update({
      where: { workspaceId_id: { workspaceId, id } },
      data: {
        name: input.name,
        isActive: input.isActive,
        signingSecretCiphertext: this.secret(input.signingSecret, workspaceId, id),
      },
    });
    this.live.publish(workspaceId, 'configuration');
    return this.publicEndpoint(row);
  }
  async createDestination(workspaceId: string, endpointId: string, input: DestinationCreateInput) {
    await this.details(workspaceId, endpointId);
    const url = await this.policy.validate(input.url);
    const row = await this.db.destination.create({
      data: { workspaceId, endpointId, name: input.name, url },
    });
    this.live.publish(workspaceId, 'configuration');
    return this.publicDestination(row);
  }
  async listDestinations(workspaceId: string, endpointId?: string) {
    if (endpointId) await this.details(workspaceId, endpointId);
    return (
      await this.db.destination.findMany({
        where: { workspaceId, endpointId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map((row) => this.publicDestination(row));
  }
  async destination(workspaceId: string, endpointId: string, id: string) {
    const row = await this.db.destination.findFirst({ where: { workspaceId, endpointId, id } });
    if (!row) throw new NotFoundException('Destination not found.');
    return this.publicDestination(row);
  }
  async updateDestination(
    workspaceId: string,
    endpointId: string,
    id: string,
    input: DestinationUpdateInput,
  ) {
    await this.destination(workspaceId, endpointId, id);
    const url = input.url === undefined ? undefined : await this.policy.validate(input.url);
    const row = await this.db.destination.update({
      where: { id, workspaceId, endpointId },
      data: { name: input.name, isActive: input.isActive, url },
    });
    this.live.publish(workspaceId, 'configuration');
    return this.publicDestination(row);
  }
}
