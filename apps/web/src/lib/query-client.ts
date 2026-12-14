/**
 * TanStack Query 客户端单例。
 *
 * 约定：所有写操作成功后显式 invalidate，不使用全局自动 refetch，
 * 以免自动保存把输入框内容覆盖掉。
 */
import { QueryClient } from '@tanstack/react-query';

import { isNormalizedApiError } from './http';

/** 全局 QueryClient。 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount: number, error: unknown): boolean => {
        // 4xx（除 429）一律不重试；网络错误最多重试 2 次。
        if (isNormalizedApiError(error)) {
          if (error.isNetworkError) return failureCount < 2;
          if (error.httpStatus === 429) return failureCount < 1;
          if (error.httpStatus >= 400 && error.httpStatus < 500) return false;
          return failureCount < 2;
        }
        return failureCount < 1;
      },
    },
    mutations: {
      retry: false,
    },
  },
});

/** Query Key 工厂（集中管理，避免拼写漂移）。 */
export const queryKeys = {
  devUsers: ['dev', 'users'] as const,
  me: ['me'] as const,
  letters: (box: string) => ['letters', box] as const,
  letter: (id: string) => ['letter', id] as const,
  events: (id: string) => ['letter', id, 'events'] as const,
  thread: (rootId: string) => ['letters', 'thread', rootId] as const,
  panelItems: ['panel', 'items'] as const,
  panelLayout: ['panel', 'layout'] as const,
  panelIcon: (id: string) => ['panel', 'icon', id] as const,
};
