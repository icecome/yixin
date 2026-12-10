import { jsx as _jsx } from "react/jsx-runtime";
/**
 * App：全局骨架 + 路由出口 + 会话初始化。
 *
 * F-01 后：
 * - `useAuthBridge()` 把 refresh 处理器注册给 http 层（401 静默刷新）；
 * - `useMe()` 在有 token 时拉取最新资料（刷新页面后头像/昵称即时正确）；
 * - **AppShell 对所有角色可见**：匿名用户同样需要顶栏（首页 / 写信 / 编号查信 / 主题切换）。
 *   受保护路由的鉴权由各自的 `RequireAuth` 负责，根组件不再按登录态短路。
 *
 * 首页由全屏动画承担展示（见 `pages/home/HomePage.tsx`），
 * 因此这里按路径给 AppShell 打开 `bleed`：主内容区脱离版心、页脚让位，
 * 其余页面保持原有 1200px 版心。
 */
import { Outlet, useLocation } from 'react-router-dom';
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
    const { pathname } = useLocation();
    // 只有首页出血：动画要占满可视区，不能被 1200px 版心与内边距框住。
    const bleed = pathname === '/';
    // 写信页要求「一屏一页信纸」：整页不滚动，纸张按剩余高度定尺寸。
    const fill = pathname === '/compose';
    return (_jsx(AppShell, { bleed: bleed, fill: fill, children: _jsx(Outlet, {}) }));
}
