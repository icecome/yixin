/**
 * App：全局骨架 + 路由出口 + 会话初始化。
 *
 * F-01 后：
 * - `useAuthBridge()` 把 refresh 处理器注册给 http 层（401 静默刷新）；
 * - `useMe()` 在有 token 时拉取最新资料（刷新页面后头像/昵称即时正确）；
 * - 顶栏对所有角色可见：访客同样需要导航与主题切换，
 *   受保护路由的鉴权由各自的 `RequireAuth` 负责，根组件不按登录态短路。
 *
 * 桌面化后这里不再用 pathname 硬编码 bleed / fill 开关：
 * 「是否铺满」由容器结构决定（`.appViewBody` 承担滚动），
 * 「是否显示返回桌面」由 `AppView` 统一决定，两者都不再需要按路由分支。
 */
import type { ReactElement } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { AppView } from './components/AppView/AppView';
import { DesktopShell } from './components/DesktopShell/DesktopShell';
import { useMe } from './features/auth/api';
import { useAuthBridge, useIsAuthenticated } from './features/session/use-session';

/**
 * 根组件。
 *
 * 为什么不在 `/` 也套应用容器：桌面壳本身就是全屏且不滚动的一层，
 * 套上 `.appViewBody` 会多出一层 `overflow: auto`，破坏「全站唯一滚动点」。
 */
export function App(): ReactElement {
  useAuthBridge();
  const authenticated = useIsAuthenticated();
  useMe(authenticated);
  const { pathname } = useLocation();
  const isDesktop = pathname === '/';

  if (isDesktop) {
    return <DesktopShell />;
  }

  return (
    <AppView>
      <Outlet />
    </AppView>
  );
}
