import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, type ConnectionOptions } from 'bullmq';
import { PrismaService } from '../database/prisma.service';

export const DELIVERY_QUEUE = 'webhook-delivery';
export function redisConnection(config: ConfigService, worker = false): ConnectionOptions {
  return {
    host: config.getOrThrow<string>('REDIS_HOST'),
    port: config.getOrThrow<number>('REDIS_PORT'),
    password: config.getOrThrow<string>('REDIS_PASSWORD'),
    maxRetriesPerRequest: worker ? null : 1,
    connectTimeout: 2000,
    ...(worker ? {} : { commandTimeout: 5000 }),
    retryStrategy: (attempt: number) => Math.min(attempt * 500, 5000),
  };
}
@Injectable()
export class DeliveryQueue {
  readonly queue: Queue<{ deliveryId: string }>;
  constructor(
    private readonly db: PrismaService,
    config: ConfigService,
  ) {
    this.queue = new Queue(DELIVERY_QUEUE, {
      connection: redisConnection(config),
      prefix: `${config.getOrThrow<string>('REDIS_KEY_PREFIX')}:bull`,
      defaultJobOptions: { attempts: 1, removeOnComplete: false, removeOnFail: false },
    });
    this.queue.on('error', () =>
      Logger.warn('Delivery queue connection unavailable. Publication will be retried.'),
    );
  }
  async ensure(id: string): Promise<void> {
    const row = await this.db.delivery.findUnique({
      where: { id },
      select: { status: true, leaseUntil: true },
    });
    if (
      !row ||
      !['PENDING', 'PROCESSING'].includes(row.status) ||
      (row.status === 'PROCESSING' && row.leaseUntil && row.leaseUntil > new Date())
    )
      return;
    const previous = await this.queue.getJob(id);
    if (previous) {
      const state = await previous.getState();
      if (!['completed', 'failed'].includes(state)) {
        await this.db.delivery.updateMany({
          where: { id, status: 'PENDING' },
          data: { queuedAt: new Date() },
        });
        return;
      }
      await previous.remove();
    }
    await this.queue.add('deliver', { deliveryId: id }, { jobId: id });
    await this.db.delivery.updateMany({
      where: { id, status: 'PENDING' },
      data: { queuedAt: new Date() },
    });
  }
  async close(): Promise<void> {
    await this.queue.close();
  }
}
