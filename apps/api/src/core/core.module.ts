/**
 * CoreModule（@Global）：配置、时钟、Prisma、重试、安全能力（密码/令牌/限流）、守卫。
 * 全局单例，各业务模块无需重复 import。
 */
import { Global, Module } from '@nestjs/common';
import { CONFIG_TOKEN } from './config/config.tokens';
import { loadEnv, type AppEnv } from './config/env.schema';
import { ClockService } from './clock/clock.service';
import { PrismaService } from './prisma/prisma.service';
import { PrismaRetryService } from './prisma/prisma-retry.service';
import { DevAuthGuard } from './guards/dev-auth.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PasswordService } from './security/password.service';
import { TokenService } from './security/token.service';
import { RateLimiterService } from './security/rate-limiter.service';

@Global()
@Module({
  providers: [
    { provide: CONFIG_TOKEN, useFactory: (): AppEnv => loadEnv(process.env) },
    ClockService,
    PrismaService,
    PrismaRetryService,
    PasswordService,
    TokenService,
    RateLimiterService,
    DevAuthGuard,
    JwtAuthGuard,
  ],
  exports: [
    CONFIG_TOKEN,
    ClockService,
    PrismaService,
    PrismaRetryService,
    PasswordService,
    TokenService,
    RateLimiterService,
    DevAuthGuard,
    JwtAuthGuard,
  ],
})
export class CoreModule {}
