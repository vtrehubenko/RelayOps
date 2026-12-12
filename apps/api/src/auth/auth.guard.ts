import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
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
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const session = await this.auth.authenticate(
      cookies?.[cookieName(this.config.get('NODE_ENV') === 'production')],
    );
    request.user = session.user;
    return true;
  }
}
