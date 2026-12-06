/**
 * 兜底补偿扫描：默认每 60000ms 扫一批 PENDING 到期 job（limit 500）+ 卡死 ACTIVE 重置。
 * 与 poller 调用同一个 `advanceDelivery`，因此「杀掉 poller 仍能送达」。
 * bootstrap() 在启动时先跑一次（进程重启后卡住的信能自愈）。
 */
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { ClockService } from '../../core/clock/clock.service';
import { DeliveryJobRepo } from './delivery-job.repo';
import { DeliveryService } from './delivery.service';

export interface CompensateSummary {
  scanned: number;
  delivered: number;
  inTransit: number;
  resetStuck: number;
}

@Injectable()
export class DeliveryCompensatorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliveryCompensatorService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private compensateHits = 0;

  constructor(
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
    private readonly clock: ClockService,
    private readonly jobs: DeliveryJobRepo,
    private readonly delivery: DeliveryService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.bootstrap();
    this.startTimer();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** 启动时先补偿一次，再启定时器。 */
  async bootstrap(): Promise<CompensateSummary> {
    const summary = await this.compensateOnce();
    this.logger.log(`补偿扫描 bootstrap 完成：${JSON.stringify(summary)}`);
    return summary;
  }

  private startTimer(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      void this.compensateOnce();
    }, Math.max(50, this.env.COMPENSATION_INTERVAL_MS));
    // 刻意 **不** unref：poller 被停止时，补偿扫描要成为唯一能阻止进程退出的句柄，
    // 保证「杀掉快轨后仍有兜底」这条链路在独立运维场景下成立。
    this.logger.log(`DeliveryCompensator 已启动（${this.env.COMPENSATION_INTERVAL_MS}ms）`);
  }

  /** 可观测金丝雀：累计补偿命中次数。 */
  getCompensateHits(): number {
    return this.compensateHits;
  }

  /**
   * 单次补偿扫描。
   */
  async compensateOnce(): Promise<CompensateSummary> {
    if (this.ticking) {
      return { scanned: 0, delivered: 0, inTransit: 0, resetStuck: 0 };
    }
    this.ticking = true;
    const summary: CompensateSummary = { scanned: 0, delivered: 0, inTransit: 0, resetStuck: 0 };
    try {
      const now = this.clock.now();
      const due = await this.jobs.findDue(now, this.env.DELIVERY_BATCH_COMPENSATION);
      summary.scanned = due.length;
      for (const job of due) {
        try {
          const result = await this.delivery.advanceDelivery(job.letterId);
          if (result.action === 'delivered') {
            summary.delivered += 1;
            this.compensateHits += 1;
          } else if (result.action === 'in_transit') {
            summary.inTransit += 1;
            this.compensateHits += 1;
          }
        } catch (error) {
          this.logger.warn(`补偿 advanceDelivery(${job.letterId}) 失败：${String(error)}`);
        }
      }
      summary.resetStuck = await this.jobs.resetStuck(now, this.env.DELIVERY_STUCK_RESET_MS);
      if (summary.resetStuck > 0) {
        this.logger.warn(`重置卡死 job ${summary.resetStuck} 条`);
      }
      return summary;
    } finally {
      this.ticking = false;
    }
  }
}
