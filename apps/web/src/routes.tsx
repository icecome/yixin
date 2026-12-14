/**
 * 路由表（react-router-dom v6 createBrowserRouter）。
 *
 * 公共路由：`/`、`/compose`、`/find`、`/letter/:letterNo`、`/sent/:letterNo`、`/login`、`/register`。
 * 受保护路由（RequireAuth）：`/inbox`、`/profile`（旧 `/mailbox` 重定向到 `/inbox`）。
 *
 * 旧状态机路由（`/letters/:id`、`/seal/:id`）保留为兼容入口，同样需要登录：
 * 它们服务草稿、封装、拆阅、撤回等慢信流程，不参与公共编号寻址。
 *
 * ═══ 代码分割口径（T11 · PRD Q5）═══
 *
 * 10 个应用页走 `lazy()` 进独立 chunk，把信纸几何（`paper-preset` +
 * `LetterComposer` + `LetterPaper`）与信件详情这些重块挪出首屏。
 *
 * **不进 chunk 的清单与理由**（改了会让首帧变差）：
 * - `App`：根骨架，`/` 与所有应用页都挂在它下面；
 * - `DesktopShell`（经 `HomePage` 间接引入）：桌面就是首屏本体，
 *   lazy 会让「打开即桌面」变成「打开先白屏再出桌面」；
 * - `AuthPage`：未登录用户访问受保护路由时立刻要它，lazy 等于把
 *   一次重定向变成两次网络往返；
 * - `RequireAuth`：守卫要在路由匹配阶段就同步返回，异步化会让
 *   受保护页先渲染再被踢走；
 * - `RouteFallback`：它是 fallback 本身，被 lazy 会形成循环等待。
 *
 * 页面一律是**具名导出**，因此每个 `lazy` 都要 `.then` 映射成 `default`。
 * 不要为了省这行改成默认导出：全仓页面都是具名导出，单独破例会让
 * 导入风格分裂成两套。
 */
import { Suspense, lazy, type ReactElement } from 'react';
import { Navigate, createBrowserRouter } from 'react-router-dom';

import { App } from './App';
import { RouteFallback } from './components/RouteFallback/RouteFallback';
import { RequireAuth } from './features/auth/RequireAuth';
import { AuthPage } from './pages/auth/AuthPage';
import { HomePage } from './pages/home/HomePage';

const ComposePage = lazy(() =>
  import('./pages/compose/ComposePage').then((m) => ({ default: m.ComposePage })),
);
const LegacyComposePage = lazy(() =>
  import('./pages/compose/LegacyComposePage').then((m) => ({ default: m.LegacyComposePage })),
);
const FindPage = lazy(() =>
  import('./pages/find/FindPage').then((m) => ({ default: m.FindPage })),
);
const InboxPage = lazy(() =>
  import('./pages/inbox/InboxPage').then((m) => ({ default: m.InboxPage })),
);
const LetterDetailPage = lazy(() =>
  import('./pages/letter-detail/LetterDetailPage').then((m) => ({ default: m.LetterDetailPage })),
);
const LegacyLetterDetailPage = lazy(() =>
  import('./pages/letter-detail/LegacyLetterDetailPage').then((m) => ({
    default: m.LegacyLetterDetailPage,
  })),
);
const MailboxPage = lazy(() =>
  import('./pages/mailbox/MailboxPage').then((m) => ({ default: m.MailboxPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const SealPage = lazy(() =>
  import('./pages/seal/SealPage').then((m) => ({ default: m.SealPage })),
);
const SentPage = lazy(() =>
  import('./pages/sent/SentPage').then((m) => ({ default: m.SentPage })),
);

/**
 * 给懒加载页面套一层 `Suspense`。
 *
 * 边界放在每个路由元素外层而不是 `AppView` 内部：`AppView` 里的
 * 顶栏与滚动容器必须常驻，边界若包住它们，切页时整块容器会被卸载重建，
 * 滚动位置与顶栏状态一并丢失。
 */
function withSuspense(element: ReactElement): ReactElement {
  return <Suspense fallback={<RouteFallback />}>{element}</Suspense>;
}

/** 应用路由。 */
export const router = createBrowserRouter([
  { path: '/login', element: <AuthPage /> },
  { path: '/register', element: <AuthPage /> },
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'compose', element: withSuspense(<ComposePage />) },
      { path: 'find', element: withSuspense(<FindPage />) },
      { path: 'letter/:letterNo', element: withSuspense(<LetterDetailPage />) },
      { path: 'sent/:letterNo', element: withSuspense(<SentPage />) },
      {
        path: 'inbox',
        element: (
          <RequireAuth>
            {withSuspense(<InboxPage />)}
          </RequireAuth>
        ),
      },
      {
        path: 'profile',
        element: (
          <RequireAuth>
            {withSuspense(<ProfilePage />)}
          </RequireAuth>
        ),
      },
      // 旧路径：/mailbox 是状态机信箱（收件 / 寄出 / 草稿），保留给慢信流程
      {
        path: 'mailbox',
        element: (
          <RequireAuth>
            {withSuspense(<MailboxPage />)}
          </RequireAuth>
        ),
      },
      // 旧状态机入口（草稿 / 封装 / 拆阅 / 撤回），仍需登录
      {
        path: 'letters/:id',
        element: (
          <RequireAuth>
            {withSuspense(<LegacyLetterDetailPage />)}
          </RequireAuth>
        ),
      },
      {
        path: 'letters/:id/edit',
        element: (
          <RequireAuth>
            {withSuspense(<LegacyComposePage />)}
          </RequireAuth>
        ),
      },
      {
        path: 'seal/:id',
        element: (
          <RequireAuth>
            {withSuspense(<SealPage />)}
          </RequireAuth>
        ),
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
