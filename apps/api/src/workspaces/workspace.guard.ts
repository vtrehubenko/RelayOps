import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { z } from 'zod';
import type { AuthRequest } from '../auth/auth.guard';
import { WorkspacesService } from './workspaces.service';

export const OwnerOnly = () => SetMetadata('workspace:owner', true);

@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(
    private readonly workspaces: WorkspacesService,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const id = z.uuid().safeParse(request.params.workspaceId);
    if (!id.success) throw new NotFoundException('Workspace not found.');
    request.workspace = await this.workspaces.membership(request.user.id, id.data);
    if (
      this.reflector.getAllAndOverride<boolean>('workspace:owner', [
        context.getHandler(),
        context.getClass(),
      ]) &&
      request.workspace.role !== 'OWNER'
    ) {
      throw new ForbiddenException('Only workspace owners may change settings.');
    }
    return true;
  }
}
