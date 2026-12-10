/**
 * 公共信件 DTO（匿名 / 注册用户发信、编号查信、邮箱往来）。
 */
import {
  LETTER_VISIBILITY_VALUES,
  MAIL_DIRECTION_VALUES,
  type LetterVisibility,
  type MailDirection,
} from '@chisu/shared-types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** 公共发信请求体。 */
export class CreatePublicLetterDto {
  /** 收件邮箱（必填） */
  @IsEmail({}, { message: '请填写有效的收件邮箱' })
  @MaxLength(254)
  toEmail!: string;

  /** 匿名联系邮箱（选填，仅回信线索） */
  @IsOptional()
  @IsEmail({}, { message: '联系邮箱格式不正确' })
  @MaxLength(254)
  contactEmail?: string | null;

  /** 标题（选填） */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string | null;

  /**
   * 纯文本正文（必填）。
   *
   * 不设上限：超长内容由服务端分块存储（见 letter-chunk.ts）。
   * 仅保留 1MB 的传输保护上限，防止单请求体过大。
   */
  @IsString()
  @MinLength(1, { message: '请写下正文' })
  @MaxLength(1_000_000, { message: '正文超出单次传输上限' })
  contentText!: string;

  /** 富文本正文（选填）。同样不设业务上限，分块存储。 */
  @IsOptional()
  @IsString()
  @MaxLength(3_000_000, { message: '富文本正文超出单次传输上限' })
  contentHtml?: string | null;

  /** 可见范围 */
  @IsOptional()
  @IsIn([...LETTER_VISIBILITY_VALUES])
  visibility?: LetterVisibility;

  /** 落款（注册默认取昵称，匿名可自填） */
  @IsOptional()
  @IsString()
  @MaxLength(40, { message: '落款最多 40 字' })
  signature?: string | null;

  /** 是否在信中展示发件邮箱 */
  @IsOptional()
  @IsBoolean()
  showEmail?: boolean;

  /** 回信指向的原信编号 */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  replyToLetterNo?: string | null;

  /** 已上传待绑定的附件 id（先传后绑） */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  attachmentIds?: string[];
}

/** 编号查询参数（路径参数无需校验器，服务层统一归一化）。 */
export class LetterNoParamDto {
  @IsString()
  @MinLength(1)
  letterNo!: string;
}

/** 我的邮箱往来列表查询。 */
export class ListMeLettersQueryDto {
  @IsOptional()
  @IsIn([...MAIL_DIRECTION_VALUES])
  direction?: MailDirection;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
