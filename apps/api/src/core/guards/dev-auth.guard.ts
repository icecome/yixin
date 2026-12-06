/**
 * 开发态替身认证守卫（保留为 `JwtAuthGuard` 的 fallback 实现）。
 *
 * 正式链路已由 `JwtAuthGuard` 接管（core/guards/jwt-auth.guard.ts）：
 * - 带 `Authorization: Bearer <accessToken>` → JWT 校验；
 * - 无 Authorization 且 `DEV_AUTH_ENABLED=true` 且非 production → 本守卫按 `x-dev-user` 兜底。
 *
 * 这样既完成了设计 §1.5「R1：删 DevAuthGuard 换 JwtAuthGuard」的替换目标
 * （控制器上不再出现 DevAuthGuard），又保留了开发态双端模拟的既有体验。
 * 生产环境本守卫一律拒绝（即使被误注册）。
 */
import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '@chisu/shared-types';
import { DomainError } from '../errors/domain-error';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from './auth-request';

export type { AuthenticatedRequest } from './auth-request';

@Injectable()
export class DevAuthGuard implements CanActivate {
  private readonly logger = new Logger(DevAuthGuard.name);

  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 生产防护：即使被误注册也一律拒绝
    if (process.env.NODE_ENV === 'production') {
      this.logger.error('DevAuthGuard 在生产环境被调用，拒绝请求');
      throw new DomainError('UNAUTHORIZED', { message: '未登录或会话已失效' });
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const headerValue = request.headers['x-dev-user'];
    const rawUserId = Array.isArray(headerValue) ? headerValue[0] : headerValue;

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new DomainError('UNAUTHORIZED');
    }
    const userId = rawUserId.trim();

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user === null || user.status !== 'ACTIVE') {
      throw new DomainError('UNAUTHORIZED');
    }

    // 与 JWT 守卫产出同一形状（AuthUser），业务层零改动
    const authUser: AuthUser = { id: user.id, handle: user.handle, displayName: user.displayName };
    request.user = authUser;
    request.authMethod = 'dev';
    return true;
  }
}
