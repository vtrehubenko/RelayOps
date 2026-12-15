import { LiveBus } from '../live/live-bus';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { DeliveryQueue } from './queue';

@Injectable()
export class DeliveryDispatcher {
  constructor(
    private readonly live: LiveBus,
    private readonly db: PrismaService,
    private readonly queue: DeliveryQueue,
  ) {}
  async dispatchOne(): Promise<boolean> {
    const token = randomUUID();
    const claimed = await this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ eventId: string }[]>`SELECT "eventId" FROM "WebhookOutbox"
        WHERE "deliveryEligible" = true AND "processedAt" IS NULL
        AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW())
        ORDER BY "createdAt", "eventId" LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!rows[0]) return null;
      await tx.webhookOutbox.update({
        where: { eventId: rows[0].eventId },
        data: { lockToken: token, lockedUntil: new Date(Date.now() + 30000) },
      });
      return rows[0].eventId;
    });
    if (!claimed) return false;
    try {
      const deliveries = await this.db.delivery.findMany({
        where: { eventId: claimed },
        select: { id: true },
      });
      for (const delivery of deliveries) await this.queue.ensure(delivery.id);
      await this.db.webhookOutbox.updateMany({
        where: { eventId: claimed, lockToken: token },
        data: { processedAt: new Date(), lockToken: null, lockedUntil: null },
      });
    } catch (error) {
      await this.db.webhookOutbox
        .updateMany({
          where: { eventId: claimed, lockToken: token },
          data: { lockToken: null, lockedUntil: null },
        })
        .catch(() => undefined);
      throw error;
    }
    return true;
  }
  async reconcile(): Promise<void> {
    // The durable schedule survives worker restarts and Redis loss. Only due work
    // becomes claimable, even if an old BullMQ job is redelivered early.
    const promoted = await this.db.delivery.updateManyAndReturn({
      select: { workspaceId: true },
      where: { status: 'RETRY_SCHEDULED', nextAttemptAt: { lte: new Date() } },
      data: { status: 'PENDING', nextAttemptAt: null, queuedAt: null },
    });
    for (const id of new Set(promoted.map((row) => row.workspaceId)))
      this.live.publish(id, 'delivery');
    const rows = await this.db.delivery.findMany({
      where: {
        OR: [
          {
            status: 'PENDING',
            OR: [{ queuedAt: null }, { queuedAt: { lt: new Date(Date.now() - 30000) } }],
          },
          { status: 'PROCESSING', leaseUntil: { lt: new Date() } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: { id: true },
    });
    for (const row of rows) await this.queue.ensure(row.id);
  }
}
