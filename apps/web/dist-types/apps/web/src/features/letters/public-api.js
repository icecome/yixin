/**
 * 公共信件相关 hooks：发信、编号查信、我的邮箱往来。
 *
 * 与既有 `features/letters/api.ts`（状态机接口）并行存在：
 * - 状态机接口服务注册用户的草稿 / 封装 / 寄出 / 拆阅 / 撤回；
 * - 本文件服务公共发信、编号查信与邮箱往来视图。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../lib/http';
/** 公共发信（匿名与注册共用；注册态由 http 层自动带 token）。 */
export function useCreatePublicLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (body) => http.post('/public/letters', body),
        onSuccess: () => {
            void client.invalidateQueries({ queryKey: ['me', 'letters'] });
        },
    });
}
/** 凭编号查看单封（公共，不需登录）。 */
export function usePublicLetter(letterNo) {
    return useQuery({
        queryKey: ['public-letter', letterNo ?? '__none__'],
        queryFn: () => http.get(`/public/letters/${encodeURIComponent(letterNo)}`),
        enabled: letterNo !== null && letterNo.length > 0,
        // 编号对应的信内容不会变，命中后无需反复取
        staleTime: 5 * 60_000,
        retry: false,
    });
}
/** 我的邮箱往来列表。 */
export function useMeLetters(args, enabled = true) {
    const search = new URLSearchParams();
    if (args.direction !== undefined && args.direction !== 'all')
        search.set('direction', args.direction);
    if (args.q !== undefined && args.q.trim().length > 0)
        search.set('q', args.q.trim());
    if (args.limit !== undefined)
        search.set('limit', String(args.limit));
    const query = search.toString();
    return useQuery({
        queryKey: ['me', 'letters', args.direction ?? 'all', args.q ?? ''],
        queryFn: () => http.get(`/me/letters${query.length > 0 ? `?${query}` : ''}`),
        enabled,
    });
}
/** 注册用户按编号查看（含参与者判定）。 */
export function useMeLetter(letterNo, enabled = true) {
    return useQuery({
        queryKey: ['me', 'letter', letterNo ?? '__none__'],
        queryFn: () => http.get(`/me/letters/${encodeURIComponent(letterNo)}`),
        enabled: enabled && letterNo !== null && letterNo.length > 0,
        staleTime: 0,
    });
}
/** 与某个地址的往来串（仅参与者）。 */
export function useMeThread(letterNo, enabled = true) {
    return useQuery({
        queryKey: ['me', 'thread', letterNo ?? '__none__'],
        queryFn: () => http.get(`/me/letters/${encodeURIComponent(letterNo)}/thread`),
        enabled: enabled && letterNo !== null && letterNo.length > 0,
        retry: false,
    });
}
