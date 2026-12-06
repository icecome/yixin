/**
 * 身份配置 DTO（F-02）：昵称 / 插画头像 / 兴趣标签 / 时区 / 城市国家 / 写作自述。
 *
 * 注意：**不提供任何文件/URL 字段**——头像只能是预设插画 key（拒真实照片）。
 */
import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString({ message: 'displayName 必须是字符串' })
  @MaxLength(40, { message: 'displayName 过长' })
  displayName?: string;

  @IsOptional()
  @IsString({ message: 'avatarKey 必须是字符串' })
  @MaxLength(40, { message: 'avatarKey 过长' })
  avatarKey?: string;

  /**
   * 兴趣标签：**只做结构校验**（数组 + 每项字符串）。
   * 数量（1–5）与单标签长度等语义校验交给 `IdentityService.normalizeInterests`，
   * 以便返回更精确的 `INTERESTS_INVALID` 错误码（而非笼统的 VALIDATION_ERROR）。
   */
  @IsOptional()
  @IsArray({ message: 'interests 必须是数组' })
  @IsString({ each: true, message: 'interests 每一项必须是字符串' })
  interests?: string[];

  @IsOptional()
  @IsString({ message: 'writingStyle 必须是字符串' })
  @MaxLength(200, { message: 'writingStyle 最多 200 字' })
  writingStyle?: string | null;

  @IsOptional()
  @IsString({ message: 'timezone 必须是字符串' })
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  city?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  country?: string | null;
}
