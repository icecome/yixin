import { jsx as _jsx } from "react/jsx-runtime";
/**
 * 路由表（react-router-dom v6 createBrowserRouter）。
 *
 * 公共路由：`/`、`/compose`、`/find`、`/letter/:letterNo`、`/sent/:letterNo`、`/login`、`/register`。
 * 受保护路由（RequireAuth）：`/inbox`、`/profile`（旧 `/mailbox` 重定向到 `/inbox`）。
 *
 * 旧状态机路由（`/letters/:id`、`/seal/:id`）保留为兼容入口，同样需要登录：
 * 它们服务草稿、封装、拆阅、撤回等慢信流程，不参与公共编号寻址。
 */
import { Navigate, createBrowserRouter } from 'react-router-dom';
import { App } from './App';
import { RequireAuth } from './features/auth/RequireAuth';
import { AuthPage } from './pages/auth/AuthPage';
import { ComposePage } from './pages/compose/ComposePage';
import { LegacyComposePage } from './pages/compose/LegacyComposePage';
import { FindPage } from './pages/find/FindPage';
import { HomePage } from './pages/home/HomePage';
import { InboxPage } from './pages/inbox/InboxPage';
import { LetterDetailPage } from './pages/letter-detail/LetterDetailPage';
import { LegacyLetterDetailPage } from './pages/letter-detail/LegacyLetterDetailPage';
import { MailboxPage } from './pages/mailbox/MailboxPage';
import { ProfilePage } from './pages/profile/ProfilePage';
import { SealPage } from './pages/seal/SealPage';
import { SentPage } from './pages/sent/SentPage';
/** 应用路由。 */
export const router = createBrowserRouter([
    { path: '/login', element: _jsx(AuthPage, {}) },
    { path: '/register', element: _jsx(AuthPage, {}) },
    {
        path: '/',
        element: _jsx(App, {}),
        children: [
            { index: true, element: _jsx(HomePage, {}) },
            { path: 'compose', element: _jsx(ComposePage, {}) },
            { path: 'find', element: _jsx(FindPage, {}) },
            { path: 'letter/:letterNo', element: _jsx(LetterDetailPage, {}) },
            { path: 'sent/:letterNo', element: _jsx(SentPage, {}) },
            {
                path: 'inbox',
                element: (_jsx(RequireAuth, { children: _jsx(InboxPage, {}) })),
            },
            {
                path: 'profile',
                element: (_jsx(RequireAuth, { children: _jsx(ProfilePage, {}) })),
            },
            // 旧路径：/mailbox 是状态机信箱（收件 / 寄出 / 草稿），保留给慢信流程
            {
                path: 'mailbox',
                element: (_jsx(RequireAuth, { children: _jsx(MailboxPage, {}) })),
            },
            // 旧状态机入口（草稿 / 封装 / 拆阅 / 撤回），仍需登录
            {
                path: 'letters/:id',
                element: (_jsx(RequireAuth, { children: _jsx(LegacyLetterDetailPage, {}) })),
            },
            {
                path: 'letters/:id/edit',
                element: (_jsx(RequireAuth, { children: _jsx(LegacyComposePage, {}) })),
            },
            {
                path: 'seal/:id',
                element: (_jsx(RequireAuth, { children: _jsx(SealPage, {}) })),
            },
            { path: '*', element: _jsx(Navigate, { to: "/", replace: true }) },
        ],
    },
]);
