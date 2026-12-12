import {
  HttpException,
  Injectable,
  ServiceUnavailableException,
  type CanActivate,
  type ExecutionContext,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';

@Injectable()
export class AuthRateGuard implements CanActivate, OnModuleDestroy {
  private connection?: Redis;
  constructor(private readonly config: ConfigService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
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
    let count: unknown;
    const connection = this.connection;
    try {
      const client = connection;
      const key = `${this.config.getOrThrow<string>('REDIS_KEY_PREFIX')}:auth-limit:${createHash(
        'sha256',
      )
        .update(request.ip ?? 'unknown')
        .digest('hex')}`;
      count = await client.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
        1,
        key,
      );
    } catch {
      connection.disconnect();
      if (this.connection === connection) this.connection = undefined;
      throw new ServiceUnavailableException(
        'Authentication temporarily unavailable. Please try again.',
      );
    }
    if (Number(count) > 10) {
      response.setHeader('Retry-After', '60');
      throw new HttpException('Too many attempts. Try again in one minute.', 429);
    }
    return true;
  }
  onModuleDestroy(): void {
    this.connection?.disconnect();
  }
}
