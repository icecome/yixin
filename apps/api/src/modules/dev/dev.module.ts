/**
 * DevModule：仅 `NODE_ENV !== 'production'` 时被 AppModule 注册（TODO 替换点 R3）。
 */
import { Module } from '@nestjs/common';
import { DeliveryModule } from '../../modules/delivery/delivery.module';
import { LetterModule } from '../../modules/letter/letter.module';
import { DevController } from './dev.controller';

@Module({
  imports: [DeliveryModule, LetterModule],
  controllers: [DevController],
})
export class DevModule {}
