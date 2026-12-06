/**
 * RequireAuth 单测（F-01 验收「未登录 302 回跳」）。
 *
 * jsdom 环境下 `import.meta.env.DEV` 为 true，因此开发态兜底也会放行；
 * 这里通过清空 session（无 token 且无 userId）构造"完全未登录"。
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RequireAuth } from '../RequireAuth';
import { useSessionStore } from '../../session/session-store';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route
          path="/mailbox"
          element={
            <RequireAuth>
              <p>受保护的信箱</p>
            </RequireAuth>
          }
        />
        <Route path="/login" element={<p>登录页</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RequireAuth', () => {
  beforeEach(() => {
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  afterEach(() => {
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  it('无 token 且无开发态身份 → 重定向到 /login（不渲染受保护内容）', () => {
    renderAt('/mailbox');
    expect(screen.getByText('登录页')).toBeTruthy();
    expect(screen.queryByText('受保护的信箱')).toBeNull();
  });

  it('持有 access token → 放行', () => {
    useSessionStore.setState({
      userId: 'u_alice',
      tokens: {
        tokenType: 'Bearer',
        accessToken: 'token',
        accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
        refreshToken: 'refresh',
        refreshTokenExpiresAt: new Date(Date.now() + 2_592_000_000).toISOString(),
      },
      user: null,
    });
    renderAt('/mailbox');
    expect(screen.getByText('受保护的信箱')).toBeTruthy();
  });

  it('开发态身份（无 token 但有 userId）→ 放行（保留双端模拟）', () => {
    useSessionStore.setState({ userId: 'u_bob', tokens: null, user: null });
    renderAt('/mailbox');
    expect(screen.getByText('受保护的信箱')).toBeTruthy();
  });
});
