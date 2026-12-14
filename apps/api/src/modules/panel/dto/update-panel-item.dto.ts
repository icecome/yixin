/**
 * 更新面板项入参。全部可选，只传要改的字段。
 */
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import type { PanelIconMode, PanelPlacement } from '@chisu/shared-types';

export class UpdatePanelItemDto {
  @IsOptional()
  @IsString({ message: 'title 必须是字符串' })
  @MinLength(1, { message: '标题不能为空' })
  @MaxLength(40, { message: '标题最多 40 个字' })
  title?: string;

  @IsOptional()
  @IsString({ message: 'target 必须是字符串' })
  @MinLength(1, { message: '链接不能为空' })
  @MaxLength(2048, { message: '链接过长' })
  target?: string;

  /** 比创建多一个 dock：Dock 项由前端固定生成，但用户可以从菜单把它移回 dock。 */
  @IsOptional()
  @IsIn(['desktop', 'menu', 'dock'], { message: 'placement 取值不合法' })
  placement?: PanelPlacement;

  @IsOptional()
  @IsBoolean({ message: 'hidden 必须是布尔值' })
  hidden?: boolean;

  @IsOptional()
  @IsIn(['auto', 'preset', 'favicon', 'upload', 'letter'], { message: 'iconMode 取值不合法' })
  iconMode?: PanelIconMode;

  @IsOptional()
  @IsString({ message: 'iconId 必须是字符串' })
  iconId?: string | null;
}
