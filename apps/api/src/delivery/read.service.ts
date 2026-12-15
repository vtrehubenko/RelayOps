import { Injectable, NotFoundException } from '@nestjs/common';
import type { Delivery, Prisma } from '@prisma/client';
import type {
  DeliveryDetails,
  DeliverySummary,
  DeliveryPage,
  DeliveryListQuery,
} from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';

function summary(row: Delivery): DeliverySummary {
  return {
    id: row.id,
    eventId: row.eventId,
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
    const where: Prisma.DeliveryWhereInput = { workspaceId, eventId };
    if (input.cursor) {
      const cursor = await this.db.delivery.findFirst({
        where: { ...where, id: input.cursor },
        select: { id: true, createdAt: true },
      });
      if (!cursor) throw new NotFoundException('Delivery cursor not found.');
      where.OR = [
        { createdAt: { gt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { gt: cursor.id } },
      ];
    }
    const rows = await this.db.delivery.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: input.limit + 1,
    });
    const items = rows.slice(0, input.limit).map(summary);
    return {
      deliveryEnabled: event.dispatch?.deliveryEligible ?? false,
      items,
      nextCursor: rows.length > input.limit ? items.at(-1)!.id : null,
    };
  }
  async details(workspaceId: string, id: string): Promise<DeliveryDetails> {
    const row = await this.db.delivery.findFirst({
      where: { workspaceId, id },
      include: { attempts: { orderBy: { number: 'desc' }, take: 100 } },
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
