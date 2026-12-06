/**
 * DeliveryModule：投递权威推进 + 双轨扫描（poller / 补偿）。
 * 初始化时把 poller 绑定到 AdvanceSchedulerAdapter（LetterService 的唤醒口）。
 */
import { Inject, Module, OnModuleInit } from '@nestjs/common';
import { LetterModule } from '../letter/letter.module';
import { AdvanceSchedulerAdapter } from './advance-scheduler.adapter';
import { DeliveryService } from './delivery.service';
import { DeliveryPollerService } from './delivery-poller.service';
import { DeliveryCompensatorService } from './delivery-compensator.service';
import { DeliverySharedModule } from './delivery-shared.module';

@Module({
  imports: [LetterModule, DeliverySharedModule],
  providers: [DeliveryService, DeliveryPollerService, DeliveryCompensatorService],
  exports: [DeliveryService, DeliverySharedModule, DeliveryPollerService, DeliveryCompensatorService],
})
export class DeliveryModule implements OnModuleInit {
  constructor(
    private readonly adapter: AdvanceSchedulerAdapter,
    @Inject(DeliveryPollerService) private readonly poller: DeliveryPollerService,
  ) {}

  onModuleInit(): void {
    this.adapter.bind(this.poller);
  }
}
