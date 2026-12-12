import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { WebhookEndpoint } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RedisRateLimiter } from '../common/redis-rate-limiter';

export interface IngestionRequest extends Request {
  webhookEndpoint: WebhookEndpoint;
}
@Injectable()
export class IngestionGuard implements CanActivate {
  constructor(
    private readonly db: PrismaService,
    private readonly limiter: RedisRateLimiter,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<IngestionRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    await this.limiter.check('ingest-ip', request.ip ?? 'unknown', 300, response);
    const publicId = request.params.publicId;
    if (typeof publicId !== 'string' || !/^[a-f0-9]{48}$/.test(publicId))
      throw new NotFoundException('Endpoint not found.');
    let endpoint: WebhookEndpoint | null;
    try {
      endpoint = await this.db.webhookEndpoint.findUnique({ where: { publicId } });
    } catch {
      throw new ServiceUnavailableException('Event storage temporarily unavailable.');
    }
    if (!endpoint?.isActive) throw new NotFoundException('Endpoint not found.');
    await this.limiter.check('ingest-endpoint', endpoint.id, 120, response);
    request.webhookEndpoint = endpoint;
    return true;
  }
}
