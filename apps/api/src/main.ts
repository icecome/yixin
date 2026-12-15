/**
 * Bootstrap：全局 ValidationPipe / Filter / Interceptor、/api/v1 前缀、监听 PORT。
 */
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { buildAppModule } from './app.module';
import { bootstrapEnv } from './core/config/load-env';
import { DomainExceptionFilter } from './core/filters/domain-exception.filter';
import { RequestIdInterceptor } from './core/interceptors/request-id.interceptor';
import { PrismaService } from './core/prisma/prisma.service';

async function bootstrap(): Promise<void> {
  // 先装载 .env 并回写 process.env：@prisma/client 直读 process.env.DATABASE_URL，
  // 只构造 AppEnv 不回写会在首个查询时抛 Environment variable not found。
  const env = bootstrapEnv();
  const app = await NestFactory.create<NestExpressApplication>(buildAppModule(), { bufferLogs: false });

  // 放宽请求体上限：信件正文不设业务上限（超长走分块存储），
  // 默认 100kb 会让长信在 body-parser 阶段直接 413，分块逻辑根本没机会执行。
  app.useBodyParser('json', { limit: '8mb' });
  app.useBodyParser('urlencoded', { limit: '8mb', extended: true });

  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: true, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new DomainExceptionFilter());
  app.useGlobalInterceptors(new RequestIdInterceptor());

  app.enableShutdownHooks();
  const prisma = app.get(PrismaService);
  prisma.enableShutdownHooks(app);

  await app.listen(env.PORT);
  // eslint-disable-next-line no-console
  console.log(`[chisu-api] listening on http://localhost:${env.PORT}/api/v1 (NODE_ENV=${env.NODE_ENV})`);
}

/**
 * 启动失败时给出「可诊断」的明确日志。
 *
 * 背景（dev watch 缺陷复盘）：旧实现下端口占用只会让 node --watch 打印一行
 * `Failed running 'src/main.ts'. Waiting for file changes before restarting...`，
 * 真实原因 EADDRINUSE 被吞掉，看起来像是「进程静默卡死」。
 * 这里显式捕获 listen 阶段的错误并原样打出 err.code，确保 EADDRINUSE 一定可见。
 */
function reportStartupFailure(error: unknown, port: number): void {
  const err = error as NodeJS.ErrnoException | undefined;
  const code = err?.code ?? 'UNKNOWN';
  // eslint-disable-next-line no-console
  console.error(`[chisu-api] startup failed: ${code} ${err?.message ?? String(error)}`);
  if (code === 'EADDRINUSE') {
    // eslint-disable-next-line no-console
    console.error(
      `[chisu-api] EADDRINUSE: port ${port} is already in use. ` +
        'Kill the stale process (Windows: taskkill //F //PID <pid>) and restart, ' +
        'or set PORT to a free port.',
    );
  }
  // Prisma 初始化失败的 code 恒为 UNKNOWN，靠文案识别；给出可直接照做的处置步骤
  if (/Environment variable not found: DATABASE_URL/i.test(err?.message ?? '')) {
    // eslint-disable-next-line no-console
    console.error(
      '[chisu-api] DATABASE_URL 未生效。请确认 apps/api/.env 存在且含 DATABASE_URL（' +
        '可执行 pnpm setup:env 从 .env.example 生成）；Prisma CLI（db push / migrate / seed）' +
        '只读取 apps/api/.env，仓库根的 .env 对它无效。',
    );
  }
  process.exitCode = 1;
}

void bootstrap().catch((error: unknown) => {
  // 注意：这里不能再调用 loadEnv 取端口（env 校验本身可能抛错，会掩盖真实原因），
  // 直接回落到 process.env.PORT，仅供日志展示。
  const port = Number(process.env.PORT ?? 3001);
  reportStartupFailure(error, port);
});
