/**
 * 快轨 poller：默认每 1000ms 扫一批 PENDING 到期 job，调用 advanceDelivery。
 * 支持 stop()/start()/wake()（在 send 后立即扫一次，减少 1s 延迟）。
 */
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { ClockService } from '../../core/clock/clock.service';
import { DeliveryJobRepo } from './delivery-job.repo';
import { DeliveryService } from './delivery.service';

@Injectable()
export class DeliveryPollerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliveryPollerService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticking = false;

  constructor(
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
    private readonly clock: ClockService,
    private readonly jobs: DeliveryJobRepo,
    private readonly delivery: DeliveryService,
  ) {}

  onModuleInit(): void {
    this.start();
  }

  onModuleDestroy(): void {
    this.stop();
  }

  /** 是否运行中。 */
  isRunning(): boolean {
    return this.running;
  }

  /** 启动定时器（幂等）。 */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.tick();
    }, Math.max(20, this.env.DELIVERY_POLL_INTERVAL_MS));
    this.timer.unref();
    this.logger.log(`DeliveryPoller 已启动（${this.env.DELIVERY_POLL_INTERVAL_MS}ms）`);
  }

  /** 停止定时器（幂等）。已计划的 tick 不再执行。 */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.logger.log('DeliveryPoller 已停止');
  }

  /** 立即扫一次（send 后调用）。 */
  async wake(): Promise<void> {
    if (!this.running) return;
    await this.tick();
  }

  /** 单次扫描（可被测试直接调用）。返回本次处理条数。 */
  async tick(): Promise<number> {
    if (this.ticking) return 0;
    if (!this.running) return 0;
    this.ticking = true;
    try {
      const now = this.clock.now();
      const due = await this.jobs.findDue(now, this.env.DELIVERY_BATCH_FAST);
      for (const job of due) {
        try {
          await this.delivery.advanceDelivery(job.letterId);
        } catch (error) {
          this.logger.warn(`advanceDelivery(${job.letterId}) 失败：${String(error)}`);
        }
      }
      return due.length;
    } catch (error) {
      this.logger.error(`poller tick 失败：${String(error)}`);
      return 0;
    } finally {
      this.ticking = false;
    }
  }
}
