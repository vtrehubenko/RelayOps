import { Injectable, NotFoundException } from '@nestjs/common';
import type { Delivery, Prisma } from '@prisma/client';
import { z } from 'zod';
import type {
  DeliveryDetails,
  DeliverySummary,
  DeliveryPage,
  DeliveryListQuery,
  ActivityQuery,
  DeliveryActivity,
} from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';

const eventRetention = { select: { payloadPurgedAt: true } } as const;
function summary(row: Delivery & { event: { payloadPurgedAt: Date | null } }): DeliverySummary {
  return {
    id: row.id,
    eventId: row.eventId,
    payloadPurgedAt: row.event.payloadPurgedAt?.toISOString() ?? null,
    destinationId: row.destinationId,
    destinationName: row.destinationName,
    url: row.url,
    status: row.status,
    attemptCount: row.attemptCount,
    maxAttempts: row.maxAttempts,
    cycleAttempts: row.attemptCount - row.replayOffset,
    nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}
@Injectable()
export class DeliveryReadService {
  constructor(private readonly db: PrismaService) {}
  async list(
    workspaceId: string,
    eventId: string,
    input: DeliveryListQuery,
  ): Promise<DeliveryPage> {
    const event = await this.db.webhookEvent.findFirst({
      where: { workspaceId, id: eventId },
      select: { dispatch: { select: { deliveryEligible: true } } },
    });
    if (!event) throw new NotFoundException('Event not found.');
    return {
      deliveryEnabled: event.dispatch?.deliveryEligible ?? false,
      ...(await this.page({ workspaceId, eventId }, input, 'asc')),
    };
  }
  async activity(workspaceId: string, input: ActivityQuery) {
    const where: Prisma.DeliveryWhereInput = { workspaceId };
    if (input.filter === 'failed') where.status = { in: ['FAILED', 'DEAD_LETTERED'] };
    if (input.filter === 'pending')
      where.status = { in: ['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'] };
    if (input.filter === 'successful') where.status = 'SUCCEEDED';
    const term = input.search;
    if (term)
      where.AND = {
        OR: [
          { destinationName: { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
          ...(z.uuid().safeParse(term).success ? [{ id: term }, { eventId: term }] : []),
        ],
      };
    return this.page(where, input, input.order ?? 'desc');
  }
  private async page(
    where: Prisma.DeliveryWhereInput,
    input: DeliveryListQuery,
    order: 'asc' | 'desc',
  ): Promise<DeliveryActivity> {
    const compare = order === 'asc' ? 'gt' : 'lt';
    if (input.cursor) {
      const cursor = await this.db.delivery.findFirst({
        where: { ...where, id: input.cursor },
        select: { id: true, createdAt: true },
      });
      if (!cursor) throw new NotFoundException('Delivery cursor not found.');
      where.OR = [
        { createdAt: { [compare]: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { [compare]: cursor.id } },
      ];
    }
    const rows = await this.db.delivery.findMany({
      where,
      include: { event: eventRetention },
      orderBy: [{ createdAt: order }, { id: order }],
      take: input.limit + 1,
    });
    const items = rows.slice(0, input.limit).map(summary);
    return {
      items,
      nextCursor: rows.length > input.limit ? items.at(-1)!.id : null,
    };
  }
  async details(workspaceId: string, id: string): Promise<DeliveryDetails> {
    const row = await this.db.delivery.findFirst({
      where: { workspaceId, id },
      include: { event: eventRetention, attempts: { orderBy: { number: 'desc' }, take: 100 } },
    });
    if (!row) throw new NotFoundException('Delivery not found.');
    return {
      ...summary(row),
      attemptsTruncated: row.attemptCount > row.attempts.length,
      attempts: row.attempts.map((attempt) => ({
        id: attempt.id,
        number: attempt.number,
        manual: attempt.manual,
        startedAt: attempt.startedAt.toISOString(),
        finishedAt: attempt.finishedAt?.toISOString() ?? null,
        statusCode: attempt.statusCode,
        durationMs: attempt.durationMs,
        errorCode: attempt.errorCode,
        retryable: attempt.retryable,
      })),
    };
  }
}
