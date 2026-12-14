/**
 * 图标上传入参。
 *
 * 图片本体走 multipart 的 `file` 字段，由 FileInterceptor 解析，不进 DTO：
 * 二进制过一遍 class-validator 只会得到一次没有信息量的类型判断。
 * DTO 只收一个可选字段 —— 图标来源 URL，写进 `panel_icon_assets.source_url`，
 * 供排查「这张图是从哪个站点抓的」。用户直接上传时该字段为空。
 */
import { IsOptional, IsString, MaxLength } from 'class-validator';

import { MAX_URL_LENGTH } from '@chisu/shared-types';

export class UploadPanelIconDto {
  @IsOptional()
  @IsString({ message: 'sourceUrl 必须是字符串' })
  @MaxLength(MAX_URL_LENGTH, { message: '链接过长' })
  sourceUrl?: string;
}
