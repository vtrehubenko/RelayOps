import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class ReadinessService implements OnModuleDestroy {
  private draining = false;
  private running?: Promise<boolean>;
  private cachedUntil = 0;
  private available = false;
  private redis?: Redis;

  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}

  drain() {
    this.draining = true;
  }

  onModuleDestroy() {
    this.drain();
    this.redis?.disconnect();
  }

  async ready(): Promise<boolean> {
    if (this.draining) return false;
    if (Date.now() < this.cachedUntil) return this.available;
    // Keep at most one probe in flight even if the driver outlives the HTTP deadline.
    this.running ??= this.probe()
      .catch(() => false)
      .then((ok) => {
        this.available = ok;
        this.cachedUntil = Date.now() + 1000;
        this.running = undefined;
        return ok;
      });
    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        this.running,
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), 2000);
        }),
      ]);
      return result && !this.draining;
    } finally {
      clearTimeout(timer);
    }
  }

  private async probe() {
    this.redis ??= new Redis({
      host: this.config.getOrThrow<string>('REDIS_HOST'),
      port: this.config.getOrThrow<number>('REDIS_PORT'),
      password: this.config.getOrThrow<string>('REDIS_PASSWORD'),
      connectTimeout: 1000,
      commandTimeout: 1200,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    }).on('error', () => {});
    const redis = this.redis;
    const [schema, ping] = await Promise.allSettled([
      this.db.$queryRaw`SELECT "payloadPurgedAt" FROM "WebhookEvent" LIMIT 0`,
      redis.ping(),
    ]);
    if (ping.status === 'rejected' || ping.value !== 'PONG') {
      redis.disconnect();
      this.redis = undefined;
      return false;
    }
    return schema.status === 'fulfilled';
  }
}
