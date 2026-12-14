/**
 * App：全局骨架 + 路由出口 + 会话初始化。
 *
 * - `useAuthBridge()` 把 refresh 处理器注册给 http 层（401 静默刷新）；
 * - `useMe()` 在有 token 时拉取最新资料（刷新页面后头像/昵称即时正确）。
 *
 * ═══ 桌面常驻（窗口化改造后）═══
 * 桌面壳在**所有窗口化路由**下都常驻，不再「离开桌面就整棵卸载」：
 *
 * ```
 * .shell（桌面壳，锁死视口）
 *   ├─ 壁纸 / 桌面图标网格 / 竖栏
 *   └─ WindowLayer            ← 应用内容在窗口里渲染
 * ```
 *
 * 为什么不能继续用「非 `/` 就整页替换」：
 * 那样打开写信时桌面会被卸载，关闭窗口要重新拉面板数据、重新挂焦点，
 * 且「窗口」这个形态根本没有承载点 —— 这正是之前「桌面还是以前入口」的根源。
 *
 * ═══ 两条仍然走全屏的例外 ═══
 * - `/login`、`/register`：锁屏门在桌面之前，不属于应用（01 §4.3）；
 * - `/letters/:id`、`/seal/:id` 等旧状态机路由：保留 URL 兼容，但不从桌面启动，
 *   也不值得为它们做窗口（`isLegacyPath`）。
 */
import type { ReactElement } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { AppView } from './components/AppView/AppView';
import { DesktopShell } from './components/DesktopShell/DesktopShell';
import { useMe } from './features/auth/api';
import { isLegacyPath } from './features/desktop/window-route';
import { useAuthBridge, useIsAuthenticated } from './features/session/use-session';

/**
 * 根组件。
 *
 * 分支依据是「这条路由能否承载窗口」，不是「是不是首页」：
 * 凡是能投影成窗口的路由，都由桌面壳 + 窗口层渲染；其余（登录门、旧状态机）
 * 才退回全屏应用视图。
 */
export function App(): ReactElement {
  useAuthBridge();
  const authenticated = useIsAuthenticated();
  useMe(authenticated);
  const { pathname } = useLocation();

  if (isLegacyPath(pathname)) {
    return (
      <AppView>
        <Outlet />
      </AppView>
    );
  }

  return <DesktopShell />;
}
