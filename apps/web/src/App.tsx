/**
 * App：全局骨架 + 路由出口 + 会话初始化。
 *
 * F-01 后：
 * - `useAuthBridge()` 把 refresh 处理器注册给 http 层（401 静默刷新）；
 * - `useMe()` 在有 token 时拉取最新资料（刷新页面后头像/昵称即时正确）；
 * - **AppShell 对所有角色可见**：访客同样需要顶栏（首页 / 写信 / 编号查信 / 主题切换）。
 *   受保护路由的鉴权由各自的 `RequireAuth` 负责，根组件不再按登录态短路。
 *
 * 首页是桌面（见 `pages/home/HomePage.tsx` 与 `docs/05-desktop/`），
 * 因此这里按路径给 AppShell 打开 `bleed`：主内容区脱离版心、页脚让位，
 * 其余页面保持原有 1200px 版心。
 *
 * 过渡态说明：桌面目前仍渲染在顶栏之下，桌面壳自己扣掉顶栏高度。
 * 第 1 步（`docs/05-desktop/06-实施路线.md`）会让 `/` 不再渲染顶栏，
 * 届时本文件的 `bleed` 分支可以整体移除。
 */
import { Outlet, useLocation } from 'react-router-dom';

import { AppShell } from './components/AppShell/AppShell';
import { useMe } from './features/auth/api';
import { useAuthBridge, useIsAuthenticated } from './features/session/use-session';

/**
 * 根组件。
 *
 * 为什么不再按登录态短路：`/`、`/compose`、`/find`、`/letter/:letterNo` 是公共路由，
 * 访客需要看到顶栏与导航；若在这里 `return <Outlet />`，公共页面会丢失整个骨架。
 * 需要登录的页面由路由层 `RequireAuth` 单独拦截。
 */
export function App() {
  useAuthBridge();
  const authenticated = useIsAuthenticated();
  useMe(authenticated);
  const { pathname } = useLocation();
  // 只有桌面出血：要占满可视区，不能被 1200px 版心与内边距框住。
  const bleed = pathname === '/';
  // 写信页要求「一屏一页信纸」：整页不滚动，纸张按剩余高度定尺寸。
  const fill = pathname === '/compose';

  return (
    <AppShell bleed={bleed} fill={fill}>
      <Outlet />
    </AppShell>
  );
}
