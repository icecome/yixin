/**
 * DeliverySharedModule：job 仓库 + poller 唤醒口。
 * 只依赖 Prisma（@Global），不 import LetterModule —— 无循环依赖。
 */
import { Module } from '@nestjs/common';
import { AdvanceSchedulerAdapter } from './advance-scheduler.adapter';
import { ADVANCE_SCHEDULER } from './advance-scheduler';
import { DeliveryJobRepo } from './delivery-job.repo';

@Module({
  providers: [
    DeliveryJobRepo,
    AdvanceSchedulerAdapter,
    {
      provide: ADVANCE_SCHEDULER,
      useExisting: AdvanceSchedulerAdapter,
    },
  ],
  exports: [DeliveryJobRepo, AdvanceSchedulerAdapter, ADVANCE_SCHEDULER],
})
export class DeliverySharedModule {}
