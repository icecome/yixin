/**
 * 桌面布局偏好入参。columns 传 null 表示恢复自适应。
 */
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export class UpdatePanelLayoutDto {
  @IsOptional()
  @IsIn(['desktop', 'list'], { message: 'view 只能是 desktop 或 list' })
  view?: 'desktop' | 'list';

  @IsOptional()
  @IsInt({ message: 'columns 必须是整数' })
  @Min(1, { message: '列数至少 1' })
  @Max(30, { message: '列数最多 30' })
  columns?: number | null;
}
