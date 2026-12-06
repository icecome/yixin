/**
 * 认证与身份相关 TanStack Query hooks（F-01 / F-02）。
 *
 * 与 `session-store` 的分工：
 * - store 只存状态（token / user）；
 * - 本文件负责「调接口 + 成功后写 store + 失效缓存」。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  LoginRequest,
  LoginResponse,
  LogoutResponse,
  MeResponse,
  RefreshResponse,
  RegisterRequest,
  RegisterResponse,
  UpdateProfileRequest,
  UserProfile,
} from '@chisu/shared-types';

import { http, type NormalizedApiError } from '../../lib/http';
import { queryKeys } from '../../lib/query-client';
import { useSessionStore } from '../session/session-store';

/** 注册入参（带可选幂等键）。 */
export interface RegisterArgs {
  body: RegisterRequest;
  /** `Idempotency-Key`：同一次提交重试复用，避免重复建号。 */
  idempotencyKey?: string;
}

/** 注册。 */
export function useRegister() {
  const setSession = useSessionStore((state) => state.setSession);
  return useMutation<RegisterResponse, NormalizedApiError, RegisterArgs>({
    mutationFn: ({ body, idempotencyKey }: RegisterArgs) =>
      http.post<RegisterResponse>(
        '/auth/register',
        body,
        idempotencyKey !== undefined && idempotencyKey.length > 0
          ? { headers: { 'Idempotency-Key': idempotencyKey } }
          : {},
      ),
    onSuccess: (res: RegisterResponse) => {
      setSession({ userId: res.user.id, tokens: res.tokens, user: res.user });
    },
  });
}

/** 登录。 */
export function useLogin() {
  const setSession = useSessionStore((state) => state.setSession);
  return useMutation<LoginResponse, NormalizedApiError, LoginRequest>({
    mutationFn: (body: LoginRequest) => http.post<LoginResponse>('/auth/login', body),
    onSuccess: (res: LoginResponse) => {
      setSession({ userId: res.user.id, tokens: res.tokens, user: res.user });
    },
  });
}

/** 刷新（供 http 层 401 重试调用，也可在会话页手动触发）。 */
export function useRefresh() {
  const setSession = useSessionStore((state) => state.setSession);
  const tokens = useSessionStore((state) => state.tokens);
  const user = useSessionStore((state) => state.user);

  return useMutation<RefreshResponse, NormalizedApiError, void>({
    mutationFn: () => {
      const refreshToken = tokens?.refreshToken ?? '';
      return http.post<RefreshResponse>(
        '/auth/refresh',
        { refreshToken },
        { skipAuthRefresh: true },
      );
    },
    onSuccess: (res: RefreshResponse) => {
      setSession({ userId: res.user.id, tokens: res.tokens, user: res.user });
    },
    onError: () => {
      // 刷新失败 → 清会话（保持 user 为空，路由守卫会跳登录）
      if (user !== null) {
        useSessionStore.getState().clearSession();
      }
    },
  });
}

/** 登出。 */
export function useLogout() {
  const queryClient = useQueryClient();
  const clearSession = useSessionStore((state) => state.clearSession);
  const tokens = useSessionStore((state) => state.tokens);

  return useMutation<LogoutResponse, NormalizedApiError, { allDevices?: boolean }>({
    mutationFn: (body: { allDevices?: boolean }) =>
      http.post<LogoutResponse>('/auth/logout', {
        refreshToken: tokens?.refreshToken ?? null,
        allDevices: body.allDevices === true,
      }),
    onSettled: () => {
      clearSession();
      queryClient.clear();
    },
  });
}

/** 当前用户资料（`GET /me`）。 */
export function useMe(enabled = true) {
  const setUser = useSessionStore((state) => state.setUser);
  return useQuery<MeResponse, NormalizedApiError>({
    queryKey: queryKeys.me,
    queryFn: async () => {
      const res = await http.get<MeResponse>('/me');
      setUser(res.user);
      return res;
    },
    enabled,
    staleTime: 30_000,
  });
}

/** 更新身份配置（`PATCH /me`）。 */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const setUser = useSessionStore((state) => state.setUser);
  return useMutation<UserProfile, NormalizedApiError, UpdateProfileRequest>({
    mutationFn: async (body: UpdateProfileRequest) => {
      const res = await http.patch<MeResponse>('/me', body);
      return res.user;
    },
    onSuccess: (user: UserProfile) => {
      setUser(user);
      queryClient.setQueryData(queryKeys.me, { user });
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}
