/**
 * App：全局骨架 + 路由出口 + 会话初始化。
 *
 * F-01 后：
 * - `useAuthBridge()` 把 refresh 处理器注册给 http 层（401 静默刷新）；
 * - `useMe()` 在有 token 时拉取最新资料（刷新页面后头像/昵称即时正确）；
 * - **AppShell 对所有角色可见**：匿名用户同样需要顶栏（首页 / 写信 / 编号查信 / 主题切换）。
 *   受保护路由的鉴权由各自的 `RequireAuth` 负责，根组件不再按登录态短路。
 */
import { Outlet } from 'react-router-dom';

import { AppShell } from './components/AppShell/AppShell';
import { useMe } from './features/auth/api';
import { useAuthBridge, useIsAuthenticated } from './features/session/use-session';

/**
 * 根组件。
 *
 * 为什么不再按登录态短路：`/`、`/compose`、`/find`、`/letter/:letterNo` 是公共路由，
 * 匿名用户需要看到顶栏与导航；若在这里 `return <Outlet />`，公共页面会丢失整个骨架。
 * 需要登录的页面由路由层 `RequireAuth` 单独拦截。
 */
export function App() {
  useAuthBridge();
  const authenticated = useIsAuthenticated();
  useMe(authenticated);

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
