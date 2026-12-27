import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { z } from 'zod';
import { DeliveryProcessor } from './processor';
import { DeliveryDispatcher } from './dispatcher';
import { SlackDispatcher } from './failure-alerts';
import { DeliveryQueue, DELIVERY_QUEUE, redisConnection } from './queue';

@Injectable()
export class DeliveryRuntime {
  private worker?: Worker;
  private timer?: ReturnType<typeof setTimeout>;
  private tick?: Promise<void>;
  private alertTick?: Promise<void>;
  private stopping = false;
  private lastTick = 0;
  private nextReport = 0;
  private stopPromise?: Promise<void>;
  constructor(
    private readonly config: ConfigService,
    private readonly processor: DeliveryProcessor,
    private readonly dispatcher: DeliveryDispatcher,
    private readonly queue: DeliveryQueue,
    private readonly slack: SlackDispatcher,
  ) {}
  async start(): Promise<void> {
    if (this.config.get<boolean>('DELIVERY_ENABLED') !== true)
      throw new Error('Set DELIVERY_ENABLED=true to start the delivery worker.');
    this.worker = new Worker(
      DELIVERY_QUEUE,
      async (job) => {
        const input = z.object({ deliveryId: z.uuid() }).strict().parse(job.data);
        await this.processor.process(input.deliveryId);
      },
      {
        connection: redisConnection(this.config, true),
        prefix: `${this.config.getOrThrow<string>('REDIS_KEY_PREFIX')}:bull`,
        concurrency: this.config.getOrThrow<number>('DELIVERY_CONCURRENCY'),
      },
    );
    this.worker.on('error', () =>
      Logger.warn('Delivery worker infrastructure error; pending work remains recoverable.'),
    );
    this.worker.on('failed', () =>
      Logger.warn(
        'Delivery job infrastructure failure; reconciliation will recover nonterminal work.',
      ),
    );
    await this.worker.waitUntilReady();
    this.schedule();
    Logger.log('Delivery worker started. Existing ineligible events will not be sent.');
  }
  async ready(): Promise<boolean> {
    if (this.stopping || !this.worker?.isRunning() || Date.now() - this.lastTick > 20000)
      return false;
    return (await this.worker.client).status === 'ready';
  }
  private schedule(): void {
    if (this.stopping) return;
    if (!this.alertTick)
      this.alertTick = this.slack
        .dispatchOne()
        .catch(() => {
          Logger.warn('Slack alerts temporarily unavailable.');
        })
        .finally(() => {
          this.alertTick = undefined;
        });
    this.tick = (async () => {
      try {
        for (let i = 0; i < 10 && !this.stopping; i++)
          if (!(await this.dispatcher.dispatchOne())) break;
        if (!this.stopping) {
          await this.dispatcher.reconcile();
          this.lastTick = Date.now();
          if (this.lastTick >= this.nextReport) {
            this.nextReport = this.lastTick + 60000;
            const counts = await this.queue.queue.getJobCounts(
              'waiting',
              'active',
              'failed',
              'delayed',
            );
            Logger.log({ event: 'queue.snapshot', ...counts }, 'worker');
          }
        }
      } catch {
        Logger.warn('Delivery dispatcher unavailable; publication will be retried.');
      }
    })().finally(() => {
      if (!this.stopping) this.timer = setTimeout(() => this.schedule(), 1000);
    });
  }
  stop(): Promise<void> {
    this.stopPromise ??= (async () => {
      this.stopping = true;
      if (this.timer) clearTimeout(this.timer);
      await this.tick;
      await this.alertTick;
      await this.worker?.close();
      await this.queue.close();
    })();
    return this.stopPromise;
  }
}
