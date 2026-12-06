/**
 * AuthController（F-01）：`/auth/register` `/auth/login` `/auth/refresh` `/auth/logout`
 * 与协议文本 `/auth/terms`。
 *
 * 全部为 `@Public()`（除 logout 需要当前会话），限流在 service 内按 IP + email 维度执行。
 */
import { Body, Controller, Get, Headers, HttpCode, Ip, Post } from '@nestjs/common';
import type {
  AuthUser,
  LoginResponse,
  LogoutResponse,
  RefreshResponse,
  RegisterResponse,
} from '@chisu/shared-types';
import { TERMS_SUMMARY, TERMS_VERSION } from '@chisu/shared-types';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { Public } from '../../core/decorators/public.decorator';
import { AuthService } from './auth.service';
import { LoginDto, LogoutDto, RefreshDto, RegisterDto } from './dto/auth.dto';

/** 协议文本响应。 */
export interface TermsResponse {
  version: string;
  privacy: string;
  userAgreement: string;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** 注册（幂等；未勾选协议 400；超限 429）。 */
  @Public()
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<RegisterResponse> {
    return this.auth.register(dto, { ip, userAgent: userAgent ?? null, idempotencyKey: idempotencyKey ?? null });
  }

  /** 登录。 */
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
  ): Promise<LoginResponse> {
    return this.auth.login(dto, { ip, userAgent: userAgent ?? null, idempotencyKey: null });
  }

  /** 刷新（轮换 refresh token）。 */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body() dto: RefreshDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
  ): Promise<RefreshResponse> {
    return this.auth.refresh(dto, { ip, userAgent: userAgent ?? null, idempotencyKey: null });
  }

  /** 登出（撤销当前 refresh 或全部会话）。 */
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() user: AuthUser, @Body() dto: LogoutDto): Promise<LogoutResponse> {
    return this.auth.logout(user, dto);
  }

  /** 协议文本（无需登录，供注册页展示）。 */
  @Public()
  @Get('terms')
  terms(): TermsResponse {
    return { version: TERMS_VERSION, privacy: TERMS_SUMMARY.privacy, userAgreement: TERMS_SUMMARY.userAgreement };
  }
}
