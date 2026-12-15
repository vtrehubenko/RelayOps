import { Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { liveChangeSchema, type LiveChange } from '@relayops/shared';

@Injectable()
export class LiveBus implements OnModuleDestroy {
  private publisher?: Redis;
  private subscriber?: Redis;
  private readonly channel: string;
  constructor(private readonly config: ConfigService) {
    this.channel = this.config.getOrThrow<string>('REDIS_KEY_PREFIX') + ':live';
  }
  private connect() {
    const redis = new Redis({
      host: this.config.getOrThrow<string>('REDIS_HOST'),
      port: this.config.getOrThrow<number>('REDIS_PORT'),
      password: this.config.getOrThrow<string>('REDIS_PASSWORD'),
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      commandTimeout: 3000,
      autoResubscribe: false,
      retryStrategy: (attempt) => Math.min(500 * attempt, 5000),
    });
    redis.on('error', () => {
      /* Connection loss is handled by the subscriber's close event. */
    });
    return redis;
  }

  // Publication must never change the result of a committed write or block a delivery.
  publish(workspaceId: string, type: LiveChange['type'], eventId?: string) {
    this.publisher ??= this.connect();
    if (this.publisher.status === 'reconnecting') return;
    void this.publisher
      .publish(this.channel, JSON.stringify({ workspaceId, type, eventId }))
      .catch(() => undefined);
  }

  subscribe(receive: (message: LiveChange) => void, availability: (ready: boolean) => void) {
    const redis = this.connect();
    this.subscriber = redis;
    redis.on('message', (_, value: string) => {
      if (value.length > 256) return;
      try {
        const parsed = liveChangeSchema.safeParse(JSON.parse(value));
        if (parsed.success) receive(parsed.data);
      } catch {
        /* Ignore malformed messages. */
      }
    });
    redis.on('close', () => availability(false));
    redis.on('ready', () => {
      void redis
        .subscribe(this.channel)
        .then(() => availability(true))
        .catch(() => redis.disconnect(true));
    });
  }
  onModuleDestroy() {
    this.publisher?.disconnect();
    this.subscriber?.disconnect();
  }
}

@Module({ providers: [LiveBus], exports: [LiveBus] })
export class LiveBusModule {}
