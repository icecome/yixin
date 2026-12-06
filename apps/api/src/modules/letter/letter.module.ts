/**
 * 信件模块：控制器 + 各服务。
 * 依赖 DeliverySharedModule（job 仓库 + 唤醒口），无循环依赖。
 */
import { Module } from '@nestjs/common';
import { DeliverySharedModule } from '../delivery/delivery-shared.module';
import { LetterController } from './letter.controller';
import { LetterService } from './letter.service';
import { LetterEventService } from './letter-event.service';
import { LetterEtaService } from './letter-eta.service';
import { LetterPermissionsService } from './letter-permissions.service';
import { LetterReceiptService } from './letter-receipt.service';

@Module({
  imports: [DeliverySharedModule],
  controllers: [LetterController],
  providers: [
    LetterEventService,
    LetterEtaService,
    LetterPermissionsService,
    LetterReceiptService,
    LetterService,
  ],
  exports: [LetterService, LetterEventService, LetterEtaService, LetterPermissionsService],
})
export class LetterModule {}
