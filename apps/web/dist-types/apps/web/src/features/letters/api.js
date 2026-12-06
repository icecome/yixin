/**
 * 信件相关 TanStack Query hooks（全部走后端 15 个接口契约）。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../lib/http';
import { queryKeys } from '../../lib/query-client';
/** 列表查询（GET /letters?box=...）。 */
export function useLetterList(args, enabled = true) {
    const search = new URLSearchParams({ box: args.box });
    if (args.cursor !== null && args.cursor !== undefined)
        search.set('cursor', args.cursor);
    if (args.limit !== undefined)
        search.set('limit', String(args.limit));
    return useQuery({
        queryKey: queryKeys.letters(args.box),
        queryFn: () => http.get(`/letters?${search.toString()}`),
        enabled,
    });
}
/**
 * 详情查询（GET /letters/:id）。
 *
 * `refreshKey` 用于"刷新后还原"场景：页面挂载时希望拿到**服务端最新**内容，
 * 因此默认 `staleTime: 0`；测试可显式传入不同的 key 模拟新一次加载。
 */
export function useLetterDetail(letterId, refreshKey = 0) {
    return useQuery({
        queryKey: [...queryKeys.letter(letterId ?? '__none__'), refreshKey],
        queryFn: () => http.get(`/letters/${letterId}`),
        enabled: letterId !== null && letterId.length > 0,
        staleTime: 0,
    });
}
/** 事件轨迹（GET /letters/:id/events）。 */
export function useLetterEvents(letterId, enabled = true) {
    return useQuery({
        queryKey: queryKeys.events(letterId ?? '__none__'),
        queryFn: () => http.get(`/letters/${letterId}/events?order=asc`),
        enabled: enabled && letterId !== null && letterId.length > 0,
    });
}
/** 新建草稿（POST /letters）。 */
export function useCreateLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (body) => http.post('/letters', body),
        onSuccess: (letter) => {
            client.setQueryData(queryKeys.letter(letter.id), letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
        },
    });
}
/** 保存草稿（PATCH /letters/:id，带 expectedVersion 乐观锁）。 */
export function useUpdateDraft() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId, body }) => http.patch(`/letters/${letterId}`, body),
        onSuccess: (letter) => {
            client.setQueryData(queryKeys.letter(letter.id), letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
        },
    });
}
/** 封装（POST /letters/:id/seal）。 */
export function useSealLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId, body }) => http.post(`/letters/${letterId}/seal`, body),
        onSuccess: (res) => {
            client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
        },
    });
}
/** 退回编辑（POST /letters/:id/unseal）。 */
export function useUnsealLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId, expectedVersion }) => http.post(`/letters/${letterId}/unseal`, { expectedVersion }),
        onSuccess: (letter) => {
            client.setQueryData(queryKeys.letter(letter.id), letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
        },
    });
}
/** 寄出（POST /letters/:id/send）。 */
export function useSendLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId, expectedVersion }) => http.post(`/letters/${letterId}/send`, { expectedVersion }),
        onSuccess: (res) => {
            client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('sent') });
            void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
        },
    });
}
/** 撤回（POST /letters/:id/recall）。 */
export function useRecallLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId }) => http.post(`/letters/${letterId}/recall`, {}),
        onSuccess: (res) => {
            client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('sent') });
        },
    });
}
/** 拆阅（POST /letters/:id/open）。 */
export function useOpenLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId }) => http.post(`/letters/${letterId}/open`, {}),
        onSuccess: (res) => {
            client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('inbox') });
            void client.invalidateQueries({ queryKey: queryKeys.events(res.letter.id) });
        },
    });
}
/** 建回信草稿（POST /letters/:id/reply）。 */
export function useReplyLetter() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ letterId, body }) => http.post(`/letters/${letterId}/reply`, body),
        onSuccess: (res) => {
            client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
            void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
            void client.invalidateQueries({ queryKey: queryKeys.thread(res.threadId) });
        },
    });
}
/** 对话串（GET /letters/:id/thread）。 */
export function useThread(letterId) {
    return useQuery({
        queryKey: queryKeys.thread(letterId ?? '__none__'),
        queryFn: () => http.get(`/letters/${letterId}/thread`),
        enabled: letterId !== null && letterId.length > 0,
    });
}
