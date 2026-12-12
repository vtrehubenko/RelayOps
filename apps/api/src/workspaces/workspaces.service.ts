import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { WorkspaceSummary } from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class WorkspacesService {
  constructor(private readonly db: PrismaService) {}
  async create(userId: string, name: string): Promise<WorkspaceSummary> {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'workspace';
    const workspace = await this.db.workspace.create({
      data: {
        name,
        slug: `${base}-${randomBytes(8).toString('hex')}`,
        members: { create: { userId, role: 'OWNER' } },
      },
    });
    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      createdAt: workspace.createdAt.toISOString(),
      role: 'OWNER',
    };
  }
  async list(userId: string): Promise<WorkspaceSummary[]> {
    const memberships = await this.db.workspaceMember.findMany({
      where: { userId },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map(({ role, workspace }) => ({
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      createdAt: workspace.createdAt.toISOString(),
      role,
    }));
  }
  async membership(userId: string, workspaceId: string): Promise<WorkspaceSummary> {
    const member = await this.db.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: true },
    });
    if (!member) throw new NotFoundException('Workspace not found.');
    return {
      id: member.workspace.id,
      name: member.workspace.name,
      slug: member.workspace.slug,
      createdAt: member.workspace.createdAt.toISOString(),
      role: member.role,
    };
  }
  async rename(workspace: WorkspaceSummary, name: string): Promise<WorkspaceSummary> {
    await this.db.workspace.update({ where: { id: workspace.id }, data: { name } });
    return { ...workspace, name };
  }
}
