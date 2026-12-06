/**
 * `@CurrentUser()` 参数装饰器（TODO 替换点 R2：签名不变，只换 guard 来源）。
 */
import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '@chisu/shared-types';
import type { AuthenticatedRequest } from '../guards/auth-request';
import { DomainError } from '../errors/domain-error';

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthUser => {
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.user) {
    throw new DomainError('UNAUTHORIZED');
  }
  return request.user;
});
