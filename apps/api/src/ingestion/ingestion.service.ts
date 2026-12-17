import { LiveBus } from '../live/live-bus';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type WebhookEndpoint } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { IngestionReceipt } from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';
import { decryptSecret } from '../endpoints/secret-cipher';
import { captureHeaders, inspectBody } from './payload';
import { receiptKey, verifyProvider } from './provider';

@Injectable()
export class IngestionService {
  constructor(
    private readonly live: LiveBus,
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}
  async receive(
    endpoint: WebhookEndpoint,
    rawBody: Buffer,
    headers: IncomingHttpHeaders,
  ): Promise<IngestionReceipt> {
    if (this.config.get('NODE_ENV') === 'production' && !endpoint.signingSecretCiphertext)
      throw new UnauthorizedException('Signed webhooks are required.');
    let secret: string | undefined;
    if (endpoint.signingSecretCiphertext) {
      try {
        const key = this.config.getOrThrow<string>('SECRETS_ENCRYPTION_KEY');
        secret = decryptSecret(
          endpoint.signingSecretCiphertext,
          key,
          `${endpoint.workspaceId}:${endpoint.id}`,
        );
      } catch {
        throw new ServiceUnavailableException('Signature verification temporarily unavailable.');
      }
    }
    verifyProvider(endpoint.provider, rawBody, headers, secret);
    const { contentType, bodyFormat } = inspectBody(rawBody, headers['content-type']);
    const key = receiptKey(endpoint.provider, rawBody, headers, bodyFormat === 'JSON');
    if (key !== undefined && (typeof key !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(key)))
      throw new BadRequestException('Invalid Idempotency-Key.');
    const idempotencyKeyHash =
      key === undefined ? null : createHash('sha256').update(key).digest('hex');
    const bodySha256 = createHash('sha256').update(rawBody).digest('hex');
    try {
      const event = await this.db.$transaction(async (tx) => {
        const deliveryEligible = this.config.get<boolean>('DELIVERY_ENABLED') === true;
        const targets = deliveryEligible
          ? await tx.destination.findMany({
              where: { workspaceId: endpoint.workspaceId, endpointId: endpoint.id, isActive: true },
              take: 51,
              select: { id: true, name: true, url: true },
            })
          : [];
        if (targets.length > 50)
          throw new ServiceUnavailableException('Too many active destinations.');
        return tx.webhookEvent.create({
          data: {
            workspaceId: endpoint.workspaceId,
            endpointId: endpoint.id,
            rawBody: new Uint8Array(rawBody),
            bodySize: rawBody.length,
            bodySha256,
            contentType,
            bodyFormat,
            signatureVerified: !!secret,
            headers: captureHeaders(headers),
            idempotencyKeyHash,
            dispatch: { create: { deliveryEligible } },
            deliveries: {
              create: targets.map((target) => ({
                destinationId: target.id,
                maxAttempts: this.config.getOrThrow<number>('DELIVERY_MAX_ATTEMPTS'),
                destinationName: target.name,
                url: target.url,
              })),
            },
          },
          select: { id: true },
        });
      });
      this.live.publish(endpoint.workspaceId, 'event', event.id);
      return { eventId: event.id, duplicate: false };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        idempotencyKeyHash
      ) {
        let previous;
        try {
          previous = await this.db.webhookEvent.findUnique({
            where: {
              endpointId_idempotencyKeyHash: { endpointId: endpoint.id, idempotencyKeyHash },
            },
            select: { id: true, bodySha256: true, contentType: true },
          });
        } catch {
          throw new ServiceUnavailableException('Event storage temporarily unavailable.');
        }
        if (previous) {
          if (previous.bodySha256 !== bodySha256 || previous.contentType !== contentType)
            throw new ConflictException(
              'Idempotency key already used with a different payload or media type.',
            );
          return { eventId: previous.id, duplicate: true };
        }
      }
      throw new ServiceUnavailableException('Event storage temporarily unavailable. Please retry.');
    }
  }
}
