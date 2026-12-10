/**
 * 公共信件控制器。
 *
 * 三类路由：
 * - `POST /public/letters` 公共发信（匿名 + 注册共用）；
 * - `GET /public/letters/:letterNo` 凭编号查看单封（公共）；
 * - `GET /me/letters*` 当前邮箱往来（需登录，路由在 MeLetterController）。
 *
 * 认证：前两个显式 `@Public()`；发信时若带 Authorization，仍按登录态识别发件人。
 */
import { Body, Controller, Get, Headers, HttpCode, Ip, Param, Post, Query } from '@nestjs/common';
import type {
  AuthUser,
  CreatePublicLetterResponse,
  MeLetterDetail,
  MeLettersResponse,
  MeThreadResponse,
  PublicLetterView,
} from '@chisu/shared-types';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { Public } from '../../core/decorators/public.decorator';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { RateLimiterService } from '../../core/security/rate-limiter.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { TokenService } from '../../core/security/token.service';
import { Inject } from '@nestjs/common';
import { CreatePublicLetterDto, ListMeLettersQueryDto } from './dto/public-letter.dto';
import { PublicLetterService } from './public-letter.service';

@Controller('public/letters')
export class PublicLetterController {
  constructor(
    private readonly letters: PublicLetterService,
    private readonly rateLimiter: RateLimiterService,
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  /**
   * 发信（匿名 + 注册共用）。
   *
   * 这里**不用** `@CurrentUser()`：该路由是 `@Public()`，守卫不会注入 user。
   * 若请求带了有效 Bearer，则手动解析出账号身份，让注册用户发出的信进入自己的邮箱往来。
   */
  @Public()
  @Post()
  @HttpCode(201)
  async create(
    @Body() dto: CreatePublicLetterDto,
    @Ip() ip: string,
    @Headers('authorization') authorization?: string,
    @Headers('x-dev-user') devUser?: string,
  ): Promise<CreatePublicLetterResponse> {
    this.rateLimiter.consume(
      `public-letter:${ip}`,
      this.env.PUBLIC_SEND_RATE_LIMIT_MAX,
      this.env.PUBLIC_SEND_RATE_LIMIT_WINDOW_MS,
    );
    const user = (await this.tryResolveUser(authorization)) ?? (await this.tryResolveDevUser(devUser));
    return this.letters.createLetter(dto, { user, ip });
  }

  /** 凭编号查看单封（公共）。 */
  @Public()
  @Get(':letterNo')
  async findByNumber(@Param('letterNo') letterNo: string): Promise<PublicLetterView> {
    return this.letters.findByNumber(letterNo);
  }

  /**
   * 可选登录解析：token 有效则返回账号，无效/缺失都返回 null。
   *
   * 为什么不抛错：发信是公共能力，携带过期 token 的匿名用户不应该被拦在门外；
   * 解析失败就退化为匿名发信，这是更安全也更符合直觉的行为。
   */
  private async tryResolveUser(authorization: string | undefined): Promise<AuthUser | null> {
    if (typeof authorization !== 'string') return null;
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (match === null) return null;
    try {
      const payload = this.tokens.verifyAccessToken(match[1].trim());
      const row = await this.prisma.user.findUnique({ where: { id: payload.id } });
      if (row === null || row.status !== 'ACTIVE') return null;
      return { id: row.id, handle: row.handle, displayName: row.displayName };
    } catch {
      return null;
    }
  }

  /**
   * 开发态身份兜底：与 `JwtAuthGuard` 的 `x-dev-user` 口径一致。
   *
   * 只在非生产且 `DEV_AUTH_ENABLED` 时生效，生产环境恒返回 null（视为匿名）。
   */
  private async tryResolveDevUser(devUser: string | undefined): Promise<AuthUser | null> {
    if (typeof devUser !== 'string' || devUser.trim().length === 0) return null;
    if (this.env.NODE_ENV === 'production' || !this.env.DEV_AUTH_ENABLED) return null;
    const row = await this.prisma.user.findUnique({ where: { id: devUser.trim() } });
    if (row === null || row.status !== 'ACTIVE') return null;
    return { id: row.id, handle: row.handle, displayName: row.displayName };
  }
}

/**
 * 当前邮箱往来（需登录）。
 *
 * 邮箱一律从登录态取，不接受客户端传入，避免「换个参数看别人信箱」。
 */
@Controller('me/letters')
export class MeLetterController {
  constructor(private readonly letters: PublicLetterService) {}

  /** 当前邮箱的往来列表。 */
  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() query: ListMeLettersQueryDto): Promise<MeLettersResponse> {
    return this.letters.listMine(user, query);
  }

  /** 按编号查看（参与者可看权限与往来入口）。 */
  @Get(':letterNo')
  async detail(@CurrentUser() user: AuthUser, @Param('letterNo') letterNo: string): Promise<MeLetterDetail> {
    return this.letters.findMineByNumber(user, letterNo);
  }

  /** 与某个地址的往来串（仅参与者）。 */
  @Get(':letterNo/thread')
  async thread(@CurrentUser() user: AuthUser, @Param('letterNo') letterNo: string): Promise<MeThreadResponse> {
    return this.letters.getMineThread(user, letterNo);
  }
}
