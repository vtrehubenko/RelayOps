import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';

const inactive: Prisma.WebhookEventWhereInput = {
  payloadPurgedAt: null,
  deliveries: { none: { status: { in: ['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'] } } },
};

@Injectable()
export class DataRetention implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    if (!this.config.get<number>('PAYLOAD_RETENTION_DAYS')) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.sweep()
        .catch(() => {
          Logger.warn('Data retention batch failed. It will be retried.');
        })
        .finally(() => {
          this.running = undefined;
        });
    }, 60000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }
  async sweep() {
    const days = this.config.get<number>('PAYLOAD_RETENTION_DAYS');
    if (!days) return;
    const now = new Date();
    const cutoff = new Date(now.getTime() - days * 86400000);
    await this.db.$transaction(
      async (tx) => {
        const expired = await tx.session.findMany({
          where: { expiresAt: { lte: now } },
          select: { id: true },
          orderBy: { expiresAt: 'asc' },
          take: 500,
        });
        if (expired.length)
          await tx.session.deleteMany({
            where: { id: { in: expired.map((row) => row.id) }, expiresAt: { lte: now } },
          });
        // Multiple API replicas can sweep concurrently. Replay takes the same row lock.
        const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT e.id FROM "WebhookEvent" e
        WHERE e."payloadPurgedAt" IS NULL AND e."receivedAt" < ${cutoff}
        AND NOT EXISTS (SELECT 1 FROM "Delivery" d WHERE d."workspaceId"=e."workspaceId"
          AND d."eventId"=e.id AND d.status IN ('PENDING','PROCESSING','RETRY_SCHEDULED'))
        ORDER BY e."receivedAt",e.id LIMIT 200 FOR UPDATE OF e SKIP LOCKED`;
        if (!rows.length) return;
        // Recheck with a fresh statement snapshot after acquiring the locks.
        await tx.webhookEvent.updateMany({
          where: { ...inactive, id: { in: rows.map((row) => row.id) }, receivedAt: { lt: cutoff } },
          data: { headers: {}, rawBody: new Uint8Array(0), payloadPurgedAt: now },
        });
      },
      { isolationLevel: 'ReadCommitted', timeout: 15000 },
    );
  }
}
