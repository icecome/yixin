/**
 * 重排入参：一次提交整个位置下的顺序，避免逐项 PATCH 的中间态。
 */
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsString } from 'class-validator';

export class ReorderPanelItemsDto {
  @IsIn(['desktop', 'menu'], { message: 'placement 只能是 desktop 或 menu' })
  placement!: 'desktop' | 'menu';

  @IsArray({ message: 'orderedIds 必须是数组' })
  @ArrayNotEmpty({ message: 'orderedIds 不能为空' })
  @ArrayMaxSize(500, { message: '一次最多重排 500 项' })
  @IsString({ each: true, message: 'orderedIds 每一项必须是字符串' })
  orderedIds!: string[];
}
