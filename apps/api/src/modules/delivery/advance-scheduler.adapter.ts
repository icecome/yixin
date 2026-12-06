/**
 * 唤醒口适配器：默认空实现；由 DeliveryModule 在初始化时注入真实 poller。
 */
import { Injectable } from '@nestjs/common';
import type { DeliveryPollerService } from './delivery-poller.service';
import type { AdvanceScheduler } from './advance-scheduler';

@Injectable()
export class AdvanceSchedulerAdapter implements AdvanceScheduler {
  private target: DeliveryPollerService | null = null;

  /** 绑定真实 poller（由 DeliveryModule 在 bootstrap 时调用）。 */
  bind(poller: DeliveryPollerService): void {
    this.target = poller;
  }

  async wake(): Promise<void> {
    if (this.target === null) return;
    await this.target.wake();
  }
}
