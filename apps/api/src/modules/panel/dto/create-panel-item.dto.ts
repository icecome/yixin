/**
 * 创建面板项入参。kind 固定 link：内置应用由前端注册表提供，不走接口创建。
 */
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import type { PanelIconMode, PanelPlacement } from '@chisu/shared-types';

export class CreatePanelItemDto {
  @IsString({ message: 'title 必须是字符串' })
  @MinLength(1, { message: '标题不能为空' })
  @MaxLength(40, { message: '标题最多 40 个字' })
  title!: string;

  /** 原始 URL。这里只做长度粗筛，协议与合法性由 service 里的 normalizePanelUrl 判定。 */
  @IsString({ message: 'target 必须是字符串' })
  @MinLength(1, { message: '链接不能为空' })
  @MaxLength(2048, { message: '链接过长' })
  target!: string;

  @IsOptional()
  @IsIn(['desktop', 'menu'], { message: 'placement 只能是 desktop 或 menu' })
  placement?: Extract<PanelPlacement, 'desktop' | 'menu'>;

  @IsOptional()
  @IsIn(['auto', 'preset', 'favicon', 'upload', 'letter'], { message: 'iconMode 取值不合法' })
  iconMode?: PanelIconMode;
}
