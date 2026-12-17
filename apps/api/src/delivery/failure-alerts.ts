import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { slackWebhookSchema } from '@relayops/shared';
import { PrismaService } from '../database/prisma.service';
import { decryptSecret } from '../endpoints/secret-cipher';
import { DeliveryHttpClient } from './http-client';

// Persist the intent in the same transaction that finishes the delivery. Never snapshot the webhook URL.
export async function recordFailure(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  deliveryId: string,
  attempt: number,
) {
  const settings = await tx.notificationSettings.findUnique({
    where: { workspaceId },
    select: { inApp: true, slackVersion: true },
  });
  if (settings?.slackVersion)
    await tx.slackAlert.create({
      data: { workspaceId, deliveryId, attempt, slackVersion: settings.slackVersion },
    });
  return settings?.inApp ?? true;
}

@Injectable()
export class SlackDispatcher {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly http: DeliveryHttpClient,
  ) {}
  async dispatchOne() {
    const now = new Date();
    const alert = await this.db.slackAlert.findFirst({
      where: { dueAt: { lte: now } },
      orderBy: { dueAt: 'asc' },
      include: { delivery: { select: { eventId: true } } },
    });
    if (!alert) return;
    const { id, workspaceId, deliveryId, slackVersion, tries } = alert;
    const claim = await this.db.slackAlert.updateMany({
      where: { id, tries, dueAt: { lte: now } },
      data: { tries: { increment: 1 }, dueAt: new Date(now.getTime() + 60000) },
    });
    if (!claim.count) return;
    const where = { id, tries: tries + 1 };
    const settings = await this.db.notificationSettings.findUnique({ where: { workspaceId } });
    // A disconnected or replaced hook must not receive alerts from the previous configuration.
    if (!settings?.slackCiphertext || settings.slackVersion !== slackVersion || tries >= 3) {
      await this.db.slackAlert.updateMany({ where, data: { dueAt: null } });
      return;
    }
    let retryMs = 0;
    let sentAt: Date | null = null;
    try {
      const url = slackWebhookSchema.parse(
        decryptSecret(
          settings.slackCiphertext,
          this.config.getOrThrow<string>('SECRETS_ENCRYPTION_KEY'),
          'slack:' + workspaceId,
        ),
      );
      const text =
        'RelayOps delivery ' +
        deliveryId +
        ' failed on attempt ' +
        alert.attempt +
        '. Event ' +
        alert.delivery.eventId +
        ' in workspace ' +
        workspaceId +
        '.';
      const result = await this.http.send({
        url,
        body: Buffer.from(JSON.stringify({ text })),
        contentType: 'application/json',
        eventId: alert.delivery.eventId,
        deliveryId: id,
        timeoutMs: 5000,
      });
      if (!result.errorCode) sentAt = new Date();
      else if (result.retryable) retryMs = Math.max(result.retryAfterMs ?? 0, 15000 * 2 ** tries);
    } catch {
      Logger.warn(
        'Unable to prepare a Slack alert. Check the workspace notification configuration.',
      );
    }
    const dueAt =
      retryMs > 0 && retryMs <= 86400000 && tries < 2 ? new Date(Date.now() + retryMs) : null;
    await this.db.slackAlert.updateMany({ where, data: { sentAt, dueAt } });
    if (!sentAt && !dueAt) Logger.warn('A Slack alert failed permanently.');
  }
}
