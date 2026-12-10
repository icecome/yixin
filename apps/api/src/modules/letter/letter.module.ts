/**
 * 信件模块：控制器 + 各服务。
 * 依赖 DeliverySharedModule（job 仓库 + 唤醒口），无循环依赖。
 *
 * 控制器分两组：
 * - LetterController：状态机接口（草稿 / 封装 / 寄出 / 拆阅 / 撤回），全部需登录；
 * - PublicLetterController + MeLetterController：公共发信、编号查信、邮箱往来。
 */
import { Module } from '@nestjs/common';
import { DeliverySharedModule } from '../delivery/delivery-shared.module';
import { LetterController } from './letter.controller';
import { MeLetterController, PublicLetterController } from './public-letter.controller';
import { LetterService } from './letter.service';
import { PublicLetterService } from './public-letter.service';
import { AttachmentController } from './attachment.controller';
import { AttachmentService } from './attachment.service';
import { LetterEventService } from './letter-event.service';
import { LetterEtaService } from './letter-eta.service';
import { LetterPermissionsService } from './letter-permissions.service';
import { LetterReceiptService } from './letter-receipt.service';

@Module({
  imports: [DeliverySharedModule],
  controllers: [LetterController, PublicLetterController, MeLetterController, AttachmentController],
  providers: [
    LetterEventService,
    LetterEtaService,
    LetterPermissionsService,
    LetterReceiptService,
    LetterService,
    PublicLetterService,
    AttachmentService,
  ],
  exports: [
    LetterService,
    PublicLetterService,
    LetterEventService,
    LetterEtaService,
    LetterPermissionsService,
    AttachmentService,
  ],
})
export class LetterModule {}
