import {
  HttpException,
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import type { Response } from 'express';

@Injectable()
export class RedisRateLimiter implements OnModuleDestroy {
  private connection?: Redis;
  constructor(private readonly config: ConfigService) {}
  async check(
    namespace: string,
    identity: string,
    limit: number,
    response: Response,
  ): Promise<void> {
    if (!this.connection) {
      this.connection = new Redis({
        host: this.config.getOrThrow<string>('REDIS_HOST'),
        port: this.config.getOrThrow<number>('REDIS_PORT'),
        password: this.config.getOrThrow<string>('REDIS_PASSWORD'),
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
        commandTimeout: 3000,
        retryStrategy: () => null,
      });
      this.connection.on('error', () => {});
    }
    const connection = this.connection;
    let count: unknown;
    try {
      const key = `${this.config.getOrThrow<string>('REDIS_KEY_PREFIX')}:${namespace}:${createHash('sha256').update(identity).digest('hex')}`;
      count = await connection.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
        1,
        key,
      );
    } catch {
      connection.disconnect();
      if (this.connection === connection) this.connection = undefined;
      throw new ServiceUnavailableException(
        'Request limiting temporarily unavailable. Please try again.',
      );
    }
    if (Number(count) > limit) {
      response.setHeader('Retry-After', '60');
      throw new HttpException('Too many requests. Try again in one minute.', 429);
    }
  }
  onModuleDestroy(): void {
    this.connection?.disconnect();
  }
}
