/**
 * 认证 DTO（F-01）：注册 / 登录 / 刷新 / 登出。
 *
 * 校验策略：
 * - 结构校验（类型/长度/枚举）交给 class-validator（400 `VALIDATION_ERROR` + `details.fields`）；
 * - 语义校验（密码强度、协议勾选、照片头像）交给 service，返回更精确的业务错误码。
 */
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

/** 邮箱归一（trim + 小写），保证 `  ALICE@X.COM ` 与 `alice@x.com` 等价。 */
const normalizeEmailField = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmailField)
  @IsEmail({}, { message: 'email 请填写有效邮箱' })
  @MaxLength(254, { message: 'email 过长' })
  email!: string;

  @IsString({ message: 'password 必须是字符串' })
  @MinLength(1, { message: 'password 不能为空' })
  @MaxLength(200, { message: 'password 过长' })
  password!: string;

  @IsOptional()
  @IsString({ message: 'displayName 必须是字符串' })
  @MaxLength(40, { message: 'displayName 过长' })
  displayName?: string | null;

  /** 必须为 true 才允许注册（未勾选 → 400 TERMS_NOT_ACCEPTED） */
  @IsBoolean({ message: 'acceptedTerms 必须是布尔值' })
  acceptedTerms!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  termsVersion?: string | null;
}

export class LoginDto {
  @Transform(normalizeEmailField)
  @IsEmail({}, { message: 'email 请填写有效邮箱' })
  @MaxLength(254)
  email!: string;

  @IsString({ message: 'password 必须是字符串' })
  @MinLength(1, { message: 'password 不能为空' })
  @MaxLength(200)
  password!: string;
}

export class RefreshDto {
  @IsString({ message: 'refreshToken 必须是字符串' })
  @MinLength(1, { message: 'refreshToken 不能为空' })
  @MaxLength(200)
  refreshToken!: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  refreshToken?: string | null;

  @IsOptional()
  @IsBoolean()
  allDevices?: boolean;
}
