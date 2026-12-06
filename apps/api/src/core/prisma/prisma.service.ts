/**
 * Prisma 客户端封装。SQLite 文件库，dev 环境启用 WAL 降低写锁竞争。
 */
import { INestApplication, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // WAL 提升并发读写表现（仅 SQLite；平移到 PG 时删除）
    try {
      // journal_mode 会返回一行结果，必须用 $queryRawUnsafe
      await this.$queryRawUnsafe('PRAGMA journal_mode=WAL;');
    } catch (error) {
      this.logger.warn(`PRAGMA journal_mode 设置失败（可能非 SQLite）：${String(error)}`);
    }
    try {
      // SQLite 的 PRAGMA 在驱动层会带回一行结果，统一用 $queryRawUnsafe
      await this.$queryRawUnsafe('PRAGMA busy_timeout=5000;');
    } catch (error) {
      this.logger.warn(`PRAGMA busy_timeout 设置失败（可能非 SQLite）：${String(error)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  enableShutdownHooks(app: INestApplication): void {
    process.on('beforeExit', () => {
      void app.close();
    });
  }
}
