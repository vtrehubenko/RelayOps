import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { RedisRateLimiter } from '../common/redis-rate-limiter';
import type { CurrentUser, WorkspaceSummary } from '@relayops/shared';
import { AuthService } from './auth.service';
import { cookieName } from './session-cookie';

export interface AuthRequest extends Request {
  user: CurrentUser;
  workspace: WorkspaceSummary;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
    private readonly limiter: RedisRateLimiter,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const session = await this.auth.authenticate(
      cookies?.[cookieName(this.config.get('NODE_ENV') === 'production')],
    );
    request.user = session.user;
    await this.limiter.check(
      'session-user',
      session.user.id,
      600,
      context.switchToHttp().getResponse<Response>(),
    );
    return true;
  }
}
