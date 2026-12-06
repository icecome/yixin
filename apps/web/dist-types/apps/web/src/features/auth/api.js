/**
 * 认证与身份相关 TanStack Query hooks（F-01 / F-02）。
 *
 * 与 `session-store` 的分工：
 * - store 只存状态（token / user）；
 * - 本文件负责「调接口 + 成功后写 store + 失效缓存」。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../lib/http';
import { queryKeys } from '../../lib/query-client';
import { useSessionStore } from '../session/session-store';
/** 注册。 */
export function useRegister() {
    const setSession = useSessionStore((state) => state.setSession);
    return useMutation({
        mutationFn: ({ body, idempotencyKey }) => http.post('/auth/register', body, idempotencyKey !== undefined && idempotencyKey.length > 0
            ? { headers: { 'Idempotency-Key': idempotencyKey } }
            : {}),
        onSuccess: (res) => {
            setSession({ userId: res.user.id, tokens: res.tokens, user: res.user });
        },
    });
}
/** 登录。 */
export function useLogin() {
    const setSession = useSessionStore((state) => state.setSession);
    return useMutation({
        mutationFn: (body) => http.post('/auth/login', body),
        onSuccess: (res) => {
            setSession({ userId: res.user.id, tokens: res.tokens, user: res.user });
        },
    });
}
/** 刷新（供 http 层 401 重试调用，也可在会话页手动触发）。 */
export function useRefresh() {
    const setSession = useSessionStore((state) => state.setSession);
    const tokens = useSessionStore((state) => state.tokens);
    const user = useSessionStore((state) => state.user);
    return useMutation({
        mutationFn: () => {
            const refreshToken = tokens?.refreshToken ?? '';
            return http.post('/auth/refresh', { refreshToken }, { skipAuthRefresh: true });
        },
        onSuccess: (res) => {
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
    return useMutation({
        mutationFn: (body) => http.post('/auth/logout', {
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
    return useQuery({
        queryKey: queryKeys.me,
        queryFn: async () => {
            const res = await http.get('/me');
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
    return useMutation({
        mutationFn: async (body) => {
            const res = await http.patch('/me', body);
            return res.user;
        },
        onSuccess: (user) => {
            setUser(user);
            queryClient.setQueryData(queryKeys.me, { user });
            void queryClient.invalidateQueries({ queryKey: queryKeys.me });
        },
    });
}
