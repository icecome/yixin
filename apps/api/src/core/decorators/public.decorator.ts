/**
 * `@Public()` 装饰器：标记免认证路由（注册/登录/刷新/健康检查/协议文本）。
 */
import { SetMetadata } from '@nestjs/common';
import { PUBLIC_KEY } from '../guards/jwt-auth.guard';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_KEY, true);
