import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { DashboardSummary, WorkspaceSummary } from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class WorkspacesService {
  constructor(private readonly db: PrismaService) {}
  async dashboard(workspaceId: string): Promise<DashboardSummary> {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));
    const deliveryCounts = this.db.delivery.groupBy({
      by: ['status'],
      where: { workspaceId },
      _count: { _all: true },
    });
    const [receivedEvents, activeEndpoints, outcomes, response, days] = await this.db.$transaction(
      [
        this.db.webhookEvent.count({ where: { workspaceId } }),
        this.db.webhookEndpoint.count({ where: { workspaceId, isActive: true } }),
        deliveryCounts,
        this.db.deliveryAttempt.aggregate({
          where: { workspaceId, statusCode: { not: null } },
          _avg: { durationMs: true },
        }),
        this.db.$queryRaw<{ day: string; count: number }[]>`
        SELECT to_char("receivedAt",'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM "WebhookEvent" WHERE "workspaceId" = ${workspaceId}::uuid
        AND "receivedAt" >= ${start} GROUP BY 1`,
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const counts = new Map(outcomes.map((row) => [row.status, row._count._all]));
    const successfulDeliveries = counts.get('SUCCEEDED') ?? 0;
    const failedDeliveries = (counts.get('FAILED') ?? 0) + (counts.get('DEAD_LETTERED') ?? 0);
    const completed = successfulDeliveries + failedDeliveries;
    return {
      receivedEvents,
      activeEndpoints,
      successfulDeliveries,
      failedDeliveries,
      successRate: completed ? (100 * successfulDeliveries) / completed : null,
      averageResponseMs: response._avg.durationMs,
      pendingJobs:
        (counts.get('PENDING') ?? 0) +
        (counts.get('PROCESSING') ?? 0) +
        (counts.get('RETRY_SCHEDULED') ?? 0),
      traffic: Array.from({ length: 7 }, (_, i) => {
        const day = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
        return { day, count: days.find((row) => row.day === day)?.count ?? 0 };
      }),
    };
  }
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
