import { LiveBus } from '../live/live-bus';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { DeliveryHttpClient, type DeliveryResult } from './http-client';
import { outcome } from './retry-policy';
import { recordFailure } from './failure-alerts';

@Injectable()
export class DeliveryProcessor {
  constructor(
    private readonly live: LiveBus,
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly http: DeliveryHttpClient,
  ) {}
  async process(id: string): Promise<void> {
    const timeoutMs = this.config.getOrThrow<number>('DELIVERY_TIMEOUT_MS');
    const token = randomUUID();
    const now = new Date();
    const claimed = await this.db.$transaction(async (tx) => {
      const updated = await tx.delivery.updateMany({
        where: {
          id,
          OR: [{ status: 'PENDING' }, { status: 'PROCESSING', leaseUntil: { lt: now } }],
        },
        data: {
          status: 'PROCESSING',
          claimToken: token,
          leaseUntil: new Date(now.getTime() + timeoutMs + 60000),
          startedAt: now,
          finishedAt: null,
        },
      });
      if (!updated.count) return null;
      const row = await tx.delivery.findUniqueOrThrow({
        where: { id },
        include: {
          event: { include: { endpoint: { select: { isActive: true } } } },
          destination: { select: { isActive: true } },
        },
      });
      const interrupted = await tx.deliveryAttempt.findMany({
        where: { deliveryId: id, finishedAt: null },
        select: { id: true, startedAt: true },
      });
      for (const attempt of interrupted)
        await tx.deliveryAttempt.update({
          where: { id: attempt.id },
          data: {
            finishedAt: now,
            durationMs: Math.min(
              2147483647,
              Math.max(0, now.getTime() - attempt.startedAt.getTime()),
            ),
            errorCode: 'INTERRUPTED',
            retryable: true,
          },
        });
      // An interrupted request consumes budget even when its outcome is unknown.
      if (row.attemptCount - row.replayOffset >= row.maxAttempts) {
        await tx.delivery.update({
          where: { id },
          data: { status: 'DEAD_LETTERED', finishedAt: now, claimToken: null, leaseUntil: null },
        });
        const notify = await recordFailure(tx, row.workspaceId, id, row.attemptCount);
        return { row, attempt: null, notify };
      }
      const number = row.attemptCount + 1;
      await tx.delivery.update({ where: { id }, data: { attemptCount: number } });
      const attempt = await tx.deliveryAttempt.create({
        data: {
          workspaceId: row.workspaceId,
          deliveryId: id,
          number,
          manual: row.replayOffset > 0 && row.attemptCount === row.replayOffset,
          startedAt: now,
        },
      });
      return { row, attempt };
    });
    if (!claimed) return;
    const { row, attempt } = claimed;
    this.live.publish(row.workspaceId, 'delivery');
    if (!attempt) {
      if (claimed.notify) this.live.publish(row.workspaceId, 'failure', row.eventId);
      return;
    }
    const result: DeliveryResult =
      !row.destination.isActive ||
      !row.event.endpoint.isActive ||
      row.event.payloadPurgedAt ||
      (this.config.get('NODE_ENV') === 'production' && !row.event.signatureVerified)
        ? { statusCode: null, durationMs: 0, errorCode: 'INACTIVE_TARGET', retryable: false }
        : await this.http.send({
            url: row.url,
            body: Buffer.from(row.event.rawBody),
            contentType: row.event.contentType,
            eventId: row.eventId,
            deliveryId: row.id,
            timeoutMs,
          });
    const finished = await this.db.$transaction(async (tx) => {
      const finishedAt = new Date();
      const state = outcome(result, attempt.number - row.replayOffset, row.maxAttempts, finishedAt);
      const updated = await tx.delivery.updateMany({
        where: { id, status: 'PROCESSING', claimToken: token },
        data: {
          ...state,
          leaseUntil: null,
          claimToken: null,
        },
      });
      if (!updated.count) return;
      await tx.deliveryAttempt.update({
        where: { id: attempt.id },
        data: {
          statusCode: result.statusCode,
          durationMs: result.durationMs,
          errorCode: result.errorCode,
          retryable: result.retryable,
          finishedAt,
        },
      });
      if (state.status === 'FAILED' || state.status === 'DEAD_LETTERED')
        return recordFailure(tx, row.workspaceId, id, attempt.number);
      return false;
    });
    if (finished !== undefined) this.live.publish(row.workspaceId, 'delivery');
    if (finished) this.live.publish(row.workspaceId, 'failure', row.eventId);
  }
}
