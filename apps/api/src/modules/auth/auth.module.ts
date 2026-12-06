/**
 * AuthModule（F-01）：注册 / 登录 / 刷新 / 登出 / 协议文本。
 * 依赖 CoreModule（@Global）提供的 Prisma / 密码 / 令牌 / 限流能力。
 */
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
