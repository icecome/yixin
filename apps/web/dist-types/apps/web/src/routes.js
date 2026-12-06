import { jsx as _jsx } from "react/jsx-runtime";
/**
 * 路由表（react-router-dom v6 createBrowserRouter）。
 *
 * 鉴权：`/login`、`/register` 公开；其余业务页由 `RequireAuth` 包裹
 * （未登录 → `/login?next=<原路径>`）。
 */
import { Navigate, createBrowserRouter } from 'react-router-dom';
import { App } from './App';
import { RequireAuth } from './features/auth/RequireAuth';
import { AuthPage } from './pages/auth/AuthPage';
import { ComposePage } from './pages/compose/ComposePage';
import { LetterDetailPage } from './pages/letter-detail/LetterDetailPage';
import { MailboxPage } from './pages/mailbox/MailboxPage';
import { ProfilePage } from './pages/profile/ProfilePage';
import { SealPage } from './pages/seal/SealPage';
/** 应用路由。 */
export const router = createBrowserRouter([
    { path: '/login', element: _jsx(AuthPage, {}) },
    { path: '/register', element: _jsx(AuthPage, {}) },
    {
        path: '/',
        element: _jsx(App, {}),
        children: [
            { index: true, element: _jsx(Navigate, { to: "/mailbox", replace: true }) },
            {
                path: 'mailbox',
                element: (_jsx(RequireAuth, { children: _jsx(MailboxPage, {}) })),
            },
            {
                path: 'compose',
                element: (_jsx(RequireAuth, { children: _jsx(ComposePage, {}) })),
            },
            {
                path: 'letters/:id',
                element: (_jsx(RequireAuth, { children: _jsx(LetterDetailPage, {}) })),
            },
            {
                path: 'letters/:id/edit',
                element: (_jsx(RequireAuth, { children: _jsx(ComposePage, {}) })),
            },
            {
                path: 'seal/:id',
                element: (_jsx(RequireAuth, { children: _jsx(SealPage, {}) })),
            },
            {
                path: 'profile',
                element: (_jsx(RequireAuth, { children: _jsx(ProfilePage, {}) })),
            },
            { path: '*', element: _jsx(Navigate, { to: "/mailbox", replace: true }) },
        ],
    },
]);
