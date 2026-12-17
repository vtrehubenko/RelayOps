import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';
import { AuthRateGuard } from './auth-rate.guard';
import { RateLimitModule } from '../common/rate-limit.module';

@Module({
  imports: [DatabaseModule, RateLimitModule],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, AuthRateGuard],
  exports: [AuthGuard, AuthService, RateLimitModule],
})
export class AuthModule {}
