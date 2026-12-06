/**
 * SQLite 写锁重试：P2034（写冲突/死锁）与 SQLITE_BUSY 重试 3 次，指数退避 10/20/40ms。
 * 调用方（advanceDelivery / recall）必须本身幂等，重试才安全。
 */
import { Injectable, Logger } from '@nestjs/common';

const RETRY_DELAYS_MS = [10, 20, 40];

function isRetryable(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const anyErr = error as { code?: string; message?: string; meta?: unknown };
  if (anyErr.code === 'P2034') return true;
  if (typeof anyErr.message === 'string') {
    const msg = anyErr.message.toUpperCase();
    if (msg.includes('SQLITE_BUSY') || msg.includes('DATABASE IS LOCKED') || msg.includes('TIMEOUT')) {
      return true;
    }
  }
  return false;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class PrismaRetryService {
  private readonly logger = new Logger(PrismaRetryService.name);

  /**
   * 带重试执行 fn。
   */
  async withRetry<T>(fn: () => Promise<T>, label = 'prisma'): Promise<T> {
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (!isRetryable(error) || attempt === RETRY_DELAYS_MS.length) {
          throw error;
        }
        this.logger.warn(`${label} 写冲突，${RETRY_DELAYS_MS[attempt]}ms 后重试（第 ${attempt + 1} 次）`);
        await delay(RETRY_DELAYS_MS[attempt]);
      }
    }
    throw lastError;
  }
}
