/**
 * 认证守卫（F-01 正式实现，取代控制器上的 DevAuthGuard）。
 *
 * 判定顺序：
 * 1. `Authorization: Bearer <token>` 存在 → 校验 JWT（HS256）；
 *    - 过期 → 401 `TOKEN_EXPIRED`（前端据此静默 refresh）
 *    - 非法 → 401 `TOKEN_INVALID`
 *    - 校验通过后**仍查库**确认用户存在且 ACTIVE（支持停用即时生效）
 * 2. 无 Authorization 且非 production 且 `DEV_AUTH_ENABLED` → 交给 `DevAuthGuard` 兜底
 *    （`x-dev-user`，保留开发态双端模拟；生产环境恒 401）
 * 3. 都没有 → 401 `UNAUTHORIZED`
 */
import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '@chisu/shared-types';
import { CONFIG_TOKEN } from '../config/config.tokens';
import type { AppEnv } from '../config/env.schema';
import { DomainError } from '../errors/domain-error';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from '../security/token.service';
import { DevAuthGuard } from './dev-auth.guard';
import type { AuthenticatedRequest } from './auth-request';

/** 免认证标记（`@Public()`）。 */
export const PUBLIC_KEY = 'chisu:public';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devGuard: DevAuthGuard,
    private readonly tokenService: TokenService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = request.headers.authorization;
    const rawHeader = Array.isArray(authHeader) ? authHeader[0] : authHeader;

    if (typeof rawHeader === 'string' && rawHeader.trim().length > 0) {
      const bearer = this.extractBearer(rawHeader);
      if (bearer === null) {
        throw new DomainError('TOKEN_INVALID');
      }
      const authUser = await this.verifyAndLoad(bearer);
      request.user = authUser;
      request.authMethod = 'jwt';
      return true;
    }

    // 开发态兜底（生产环境 DevAuthGuard 内部会拒绝）
    const devEnabled = this.env.DEV_AUTH_ENABLED && this.env.NODE_ENV !== 'production';
    if (devEnabled) {
      return this.devGuard.canActivate(context);
    }

    throw new DomainError('UNAUTHORIZED');
  }

  private extractBearer(header: string): string | null {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (match === null) return null;
    const token = match[1].trim();
    return token.length > 0 ? token : null;
  }

  private async verifyAndLoad(token: string): Promise<AuthUser> {
    const payload = this.tokenService.verifyAccessToken(token);

    const user = await this.prisma.user.findUnique({ where: { id: payload.id } });
    if (user === null) {
      throw new DomainError('TOKEN_INVALID');
    }
    if (user.status !== 'ACTIVE') {
      throw new DomainError('ACCOUNT_DISABLED');
    }
    return { id: user.id, handle: user.handle, displayName: user.displayName };
  }
}
