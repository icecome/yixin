/**
 * RequireAuth（F-01 · 鉴权守卫）：未登录 302 回跳登录页并带 `?next=`。
 *
 * 判定规则（与验收标准「未登录 302 回跳」对齐）：
 * 1. 已登录（有 access token）→ 放行；
 * 2. 开发态（`import.meta.env.DEV`）且存在开发态身份 → 放行（保留双端模拟）；
 * 3. 其余 → `<Navigate to="/login?next=...">`（SPA 内等价 302）。
 */
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { useSessionStore } from '../session/session-store';

export interface RequireAuthProps {
  children: ReactNode;
}

/**
 * 包裹需要登录的页面。
 * @param props 见 {@link RequireAuthProps}。
 */
export function RequireAuth({ children }: RequireAuthProps) {
  const location = useLocation();
  const tokens = useSessionStore((state) => state.tokens);
  const userId = useSessionStore((state) => state.userId);
  const isDev = import.meta.env.DEV;

  const authed = tokens !== null && tokens.accessToken.length > 0;
  const devFallback = isDev && userId !== null && userId.length > 0;

  if (!authed && !devFallback) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return <>{children}</>;
}
