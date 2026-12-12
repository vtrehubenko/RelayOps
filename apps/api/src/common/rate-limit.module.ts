import { Module } from '@nestjs/common';
import { RedisRateLimiter } from './redis-rate-limiter';

@Module({ providers: [RedisRateLimiter], exports: [RedisRateLimiter] })
export class RateLimitModule {}
