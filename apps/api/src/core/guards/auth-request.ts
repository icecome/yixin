/**
 * 认证请求形状（唯一真源）。
 *
 * 从 `dev-auth.guard.ts` 抽出的原因：JWT 守卫与开发态替身守卫都需要它，
 * 若继续定义在 dev 守卫里，正式实现会反向依赖「开发态」模块。
 */
import type { Request } from 'express';
import type { AuthUser } from '@chisu/shared-types';

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  requestId?: string;
  /** 本次请求的认证方式（可观测/审计用） */
  authMethod?: 'jwt' | 'dev';
}
