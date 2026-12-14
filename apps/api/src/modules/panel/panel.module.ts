/**
 * PanelModule：桌面面板项的增删改查、布局偏好与图标资产。
 * 依赖 CoreModule（@Global）提供的 Prisma 与限流能力，无需 imports。
 */
import { Module } from '@nestjs/common';

import { PanelController } from './panel.controller';
import { PanelIconService } from './panel-icon.service';
import { PanelService } from './panel.service';

@Module({
  controllers: [PanelController],
  providers: [PanelService, PanelIconService],
  exports: [PanelService, PanelIconService],
})
export class PanelModule {}
