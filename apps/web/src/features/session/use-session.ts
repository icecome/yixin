/**
 * 会话相关 hooks（F-01）：
 * - `useEnsureSession`：读取当前用户 id（不再自动挑选开发态身份——避免绕过登录）；
 * - `useDevUsers`：开发态身份列表（登录页/顶栏的"身份替身"入口使用）；
 * - `useCurrentUserId` / `useCurrentUser` / `useIsAuthenticated`；
 * - `useAuthBridge`：把 refresh 处理器与会话失效回调注册给 http 层（401 静默重试）。
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { AuthTokens, DevUsersResponse, RefreshResponse } from '@chisu/shared-types';

import { http, setRefreshHandler, setSessionExpiredHandler } from '../../lib/http';
import { queryKeys } from '../../lib/query-client';
import { useSessionStore } from './session-store';

/** 拉取开发态用户列表（`GET /dev/users`，无需身份头）。 */
export function useDevUsers() {
  return useQuery<DevUsersResponse>({
    queryKey: queryKeys.devUsers,
    queryFn: () => http.get<DevUsersResponse>('/dev/users'),
    staleTime: 60_000,
    // 生产构建里该接口不存在，避免无意义 404 噪音
    enabled: import.meta.env.DEV,
  });
}

/** 当前用户 id（可能为 null）。 */
export function useCurrentUserId(): string | null {
  return useSessionStore((state) => state.userId);
}

/** 当前用户资料（真实登录后为服务端资料；开发态兜底为 null）。 */
export function useCurrentUser() {
  return useSessionStore((state) => state.user);
}

/** 是否已登录（持有 access token）。 */
export function useIsAuthenticated(): boolean {
  return useSessionStore((state) => state.tokens !== null && state.tokens.accessToken.length > 0);
}

/**
 * 注册 http 层的刷新处理器与会话失效回调（全局一次）。
 *
 * 为什么放在 hook 里而不是 store 顶部：`refreshHandler` 需要调用 `http`，
 * 若在 store 模块顶层注册会形成 store → http → store 的循环初始化顺序问题。
 */
export function useAuthBridge(): void {
  useEffect(() => {
    const refresh = async (): Promise<AuthTokens | null> => {
      const state = useSessionStore.getState();
      const refreshToken = state.tokens?.refreshToken ?? null;
      if (refreshToken === null || refreshToken.length === 0) return null;
      try {
        const res = await http.post<RefreshResponse>(
          '/auth/refresh',
          { refreshToken },
          { skipAuthRefresh: true },
        );
        useSessionStore.getState().setSession({ userId: res.user.id, tokens: res.tokens, user: res.user });
        return res.tokens;
      } catch {
        return null;
      }
    };

    setRefreshHandler(refresh);
    setSessionExpiredHandler(() => {
      useSessionStore.getState().clearSession();
    });

    return () => {
      setRefreshHandler(null);
      setSessionExpiredHandler(null);
    };
  }, []);
}

/**
 * 读取当前会话状态。
 *
 * 注意：**不再自动挑选开发态身份**。F-01 落地真实登录后，未登录必须被 `RequireAuth`
 * 重定向到 `/login`（验收「未登录 302 回跳」）；开发态替身改为登录页上显式点选
 * （见 `DevIdentityPicker`），避免"打开即登录"掩盖鉴权行为。
 */
export function useEnsureSession(): { userId: string | null; isLoading: boolean } {
  const userId = useSessionStore((state) => state.userId);
  return { userId, isLoading: false };
}
