import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RedisRateLimiter } from '../common/redis-rate-limiter';

@Injectable()
export class AuthRateGuard implements CanActivate {
  constructor(private readonly limiter: RedisRateLimiter) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    await this.limiter.check(
      'auth-limit',
      request.ip ?? 'unknown',
      10,
      context.switchToHttp().getResponse<Response>(),
    );
    return true;
  }
}
