/**
 * 集成测试脚手架：启动真实 Nest 应用（含 Auth/Identity/Letter/Delivery/Dev），使用独立的测试 SQLite 库。
 * 测试库文件：apps/api/prisma/test.db（每次创建前删除并 db push + 种子）。
 *
 * 认证：与生产装配一致地注册全局 `JwtAuthGuard`（APP_GUARD）。
 * 测试既可用 `x-dev-user`（DEV_AUTH_ENABLED 开发态兜底），也可走真实 JWT 链路。
 */
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaService } from '../core/prisma/prisma.service';
import { CoreModule } from '../core/core.module';
import { HealthController } from '../core/health.controller';
import { JwtAuthGuard } from '../core/guards/jwt-auth.guard';
import { AuthModule } from '../modules/auth/auth.module';
import { IdentityModule } from '../modules/identity/identity.module';
import { LetterModule } from '../modules/letter/letter.module';
import { DeliveryModule } from '../modules/delivery/delivery.module';
import { DevModule } from '../modules/dev/dev.module';
import { DomainExceptionFilter } from '../core/filters/domain-exception.filter';
import { RequestIdInterceptor } from '../core/interceptors/request-id.interceptor';

export interface TestHarness {
  app: INestApplication;
  /** supertest 代理（类型放宽以兼容 @types/supertest 的 TestAgent 声明） */
  agent: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

const NODE_BIN_DIR = resolve(__dirname, '../../node_modules/.bin');

/** 跨平台可执行文件名（Windows 需 .cmd）。 */
function bin(name: string): string {
  const base = resolve(NODE_BIN_DIR, name);
  return process.platform === 'win32' ? `${base}.cmd` : base;
}

/**
 * 创建测试应用：专用 test.db + 压缩时钟。
 */
export async function createTestApp(overrides: Record<string, string> = {}): Promise<TestHarness> {
  const apiRoot = resolve(__dirname, '../..');
  const dbFile = resolve(apiRoot, 'prisma/test.db');
  for (const p of [dbFile, `${dbFile}-journal`, `${dbFile}-wal`, `${dbFile}-shm`]) {
    if (existsSync(p)) rmSync(p, { force: true });
  }

  const env = {
    DATABASE_URL: 'file:./test.db',
    DEV_ETA_SCALE: '3600',
    RECALL_WINDOW_MS: '8000',
    // 套件默认不自动扫描，显式调用 poller.tick() / compensator.compensateOnce()
    DELIVERY_POLL_INTERVAL_MS: '1000000',
    COMPENSATION_INTERVAL_MS: '1000000',
    SYSTEM_LETTER_ETA_SECONDS: '2',
    NODE_ENV: 'test',
    // 测试默认关闭限流（F-01 限流用例显式打开）
    AUTH_RATE_LIMIT_MAX: '0',
    // 公共发信限流默认关闭；限流用例显式打开
    PUBLIC_SEND_RATE_LIMIT_MAX: '0',
    BCRYPT_ROUNDS: '4',
    DEV_AUTH_ENABLED: 'true',
    JWT_SECRET: 'test-secret',
    ...overrides,
  };
  Object.assign(process.env, env);

  execFileSync(bin('prisma'), ['db', 'push', '--skip-generate', '--force-reset'], {
    cwd: apiRoot,
    env: { ...process.env, ...env },
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  execFileSync(bin('tsx'), ['prisma/seed.ts'], {
    cwd: apiRoot,
    env: { ...process.env, ...env },
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });

  const app = await NestFactory.create(
    {
      module: class TestAppModule {},
      imports: [CoreModule, AuthModule, IdentityModule, LetterModule, DeliveryModule, DevModule],
      controllers: [HealthController],
      providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
    },
    { logger: false, abortOnError: false },
  );
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new DomainExceptionFilter());
  app.useGlobalInterceptors(new RequestIdInterceptor());
  await app.init();

  return {
    app,
    agent: () => request(app.getHttpServer()),
    close: async (): Promise<void> => {
      await app.close();
    },
  };
}

/** 取 Prisma 实例（断言数据库事实用）。 */
export function prismaOf(app: INestApplication): PrismaService {
  return app.get(PrismaService);
}

/** 稳定等待。 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const USERS = {
  ALICE: 'u_alice',
  BOB: 'u_bob',
  CAROL: 'u_carol',
} as const;

/** 便捷请求头。 */
export function h(userId: string): Record<string, string> {
  return { 'x-dev-user': userId };
}

/** 种子账号（F-01 登录用例）。 */
export const SEED_ACCOUNTS = {
  ALICE: { email: 'alice@chisu.test', password: 'chisu1234' },
  BOB: { email: 'bob@chisu.test', password: 'chisu1234' },
} as const;
