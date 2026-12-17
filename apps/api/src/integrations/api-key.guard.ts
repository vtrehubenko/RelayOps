import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { KeyScope } from '@relayops/shared';
import { tokenHash } from '../auth/auth.service';
import { RedisRateLimiter } from '../common/redis-rate-limiter';
import { PrismaService } from '../database/prisma.service';

export const Scope = (scope: KeyScope) => SetMetadata('key:scope', scope);

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: PrismaService,
    private readonly limiter: RedisRateLimiter,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    await this.limiter.check('key-ip', req.ip ?? 'unknown', 300, res);
    const token = /^Bearer (ro_[a-f0-9]{64})$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException('API key required.');
    const key = await this.db.apiKey.findUnique({
      where: { tokenHash: tokenHash(token) },
      select: { id: true, workspaceId: true, scopes: true, revokedAt: true, expiresAt: true },
    });
    if (
      !key ||
      key.revokedAt ||
      (key.expiresAt && key.expiresAt <= new Date()) ||
      key.workspaceId !== req.params.workspaceId
    )
      throw new UnauthorizedException('Invalid API key.');
    await this.limiter.check('key', key.id, 120, res);
    const required = this.reflector.get<KeyScope | undefined>('key:scope', context.getHandler());
    if (!required || !key.scopes.includes(required))
      throw new ForbiddenException('Missing key scope.');
    return true;
  }
}
