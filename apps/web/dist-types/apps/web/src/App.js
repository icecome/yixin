import { jsx as _jsx } from "react/jsx-runtime";
/**
 * App：全局骨架 + 路由出口 + 会话初始化。
 *
 * F-01 后：
 * - `useAuthBridge()` 把 refresh 处理器注册给 http 层（401 静默刷新）；
 * - `useMe()` 在有 token 时拉取最新资料（刷新页面后头像/昵称即时正确）；
 * - 未登录时**仍然渲染 `<Outlet />`**，让 `RequireAuth` 完成 302 回跳
 *   （若在此处提前 return 骨架，子路由守卫永远不会执行）。
 */
import { Outlet } from 'react-router-dom';
import { AppShell } from './components/AppShell/AppShell';
import { useMe } from './features/auth/api';
import { useAuthBridge, useEnsureSession, useIsAuthenticated } from './features/session/use-session';
/**
 * 根组件。
 */
export function App() {
    useAuthBridge();
    const authenticated = useIsAuthenticated();
    useMe(authenticated);
    const { userId } = useEnsureSession();
    // 既未登录也无开发态身份：交给子路由守卫重定向到 /login
    if (!authenticated && userId === null) {
        return _jsx(Outlet, {});
    }
    return (_jsx(AppShell, { children: _jsx(Outlet, {}) }));
}
