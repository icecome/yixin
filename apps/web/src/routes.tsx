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
  { path: '/login', element: <AuthPage /> },
  { path: '/register', element: <AuthPage /> },
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <Navigate to="/mailbox" replace /> },
      {
        path: 'mailbox',
        element: (
          <RequireAuth>
            <MailboxPage />
          </RequireAuth>
        ),
      },
      {
        path: 'compose',
        element: (
          <RequireAuth>
            <ComposePage />
          </RequireAuth>
        ),
      },
      {
        path: 'letters/:id',
        element: (
          <RequireAuth>
            <LetterDetailPage />
          </RequireAuth>
        ),
      },
      {
        path: 'letters/:id/edit',
        element: (
          <RequireAuth>
            <ComposePage />
          </RequireAuth>
        ),
      },
      {
        path: 'seal/:id',
        element: (
          <RequireAuth>
            <SealPage />
          </RequireAuth>
        ),
      },
      {
        path: 'profile',
        element: (
          <RequireAuth>
            <ProfilePage />
          </RequireAuth>
        ),
      },
      { path: '*', element: <Navigate to="/mailbox" replace /> },
    ],
  },
]);
