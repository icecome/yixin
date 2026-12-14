/**
 * 顶层装配：CoreModule（@Global）+ Auth + Identity + Letter + Delivery + Panel + DevModule（条件）。
 *
 * 认证：全局注册 `JwtAuthGuard`（APP_GUARD）。免认证路由用 `@Public()` 标注
 * （健康检查、`/auth/register|login|refresh|terms`、`/dev/users`）。
 */
import { DynamicModule, Module, Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CoreModule } from './core/core.module';
import { HealthController } from './core/health.controller';
import { JwtAuthGuard } from './core/guards/jwt-auth.guard';
import { AuthModule } from './modules/auth/auth.module';
import { IdentityModule } from './modules/identity/identity.module';
import { LetterModule } from './modules/letter/letter.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { DevModule } from './modules/dev/dev.module';
import { PanelModule } from './modules/panel/panel.module';

const isProduction = (): boolean => process.env.NODE_ENV === 'production';

/**
 * 构建 AppModule。`withDev` 默认按 NODE_ENV 判定；测试可显式覆盖。
 */
export function buildAppModule(withDev: boolean = !isProduction()): DynamicModule {
  const imports: Array<Type<unknown> | DynamicModule> = [
    CoreModule,
    AuthModule,
    IdentityModule,
    LetterModule,
    DeliveryModule,
    PanelModule,
  ];
  if (withDev) {
    imports.push(DevModule);
  }
  return {
    module: AppModule,
    imports,
    controllers: [HealthController],
    providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
  };
}

@Module({})
export class AppModule {}
