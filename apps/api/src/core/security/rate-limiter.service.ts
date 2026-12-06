/**
 * 极简进程内滑动窗口限流（F-01 验收「限流 429」）。
 *
 * 为什么不用 @nestjs/throttler：
 * - 只需覆盖 `/auth/*` 三个入口，引入整套依赖会带来 guard 顺序与全局注册的复杂度；
 * - MVP 单实例部署，进程内 Map 足够；多实例时改 Redis 计数器（保留同一接口）。
 *
 * 语义：`limit` 次 / `windowMs` 内，超出即 429 `RATE_LIMITED`，并带 `Retry-After`。
 */
import { Inject, Injectable } from '@nestjs/common';
import { CONFIG_TOKEN } from '../config/config.tokens';
import type { AppEnv } from '../config/env.schema';
import { DomainError } from '../errors/domain-error';

interface Bucket {
  hits: number[];
}

@Injectable()
export class RateLimiterService {
  private readonly buckets = new Map<string, Bucket>();
  private lastSweep = 0;

  constructor(@Inject(CONFIG_TOKEN) private readonly env: AppEnv) {}

  /**
   * 消耗一次配额。
   * @param key 维度键（如 `login:1.2.3.4`）
   * @param limit 自定义上限（缺省取 env）
   * @param windowMs 自定义窗口（缺省取 env）
   * @throws DomainError RATE_LIMITED
   */
  consume(key: string, limit?: number, windowMs?: number): void {
    const max = limit ?? this.env.AUTH_RATE_LIMIT_MAX;
    const window = windowMs ?? this.env.AUTH_RATE_LIMIT_WINDOW_MS;
    if (max <= 0 || window <= 0) return; // 关闭限流（测试可设 0）

    const now = Date.now();
    this.sweep(now, window);

    const bucket = this.buckets.get(key) ?? { hits: [] };
    bucket.hits = bucket.hits.filter((ts) => now - ts < window);
    if (bucket.hits.length >= max) {
      this.buckets.set(key, bucket);
      const oldest = bucket.hits[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((window - (now - oldest)) / 1000));
      throw new DomainError('RATE_LIMITED', {
        details: { retryAfterSeconds, limit: max, windowMs: window },
      });
    }
    bucket.hits.push(now);
    this.buckets.set(key, bucket);
  }

  /** 清空（测试用）。 */
  reset(): void {
    this.buckets.clear();
  }

  /** 每 60s 清理一次过期桶，避免内存无限增长。 */
  private sweep(now: number, window: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, bucket] of this.buckets) {
      const alive = bucket.hits.filter((ts) => now - ts < window);
      if (alive.length === 0) {
        this.buckets.delete(key);
      } else {
        bucket.hits = alive;
      }
    }
  }
}
