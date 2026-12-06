/**
 * 信件相关 TanStack Query hooks（全部走后端 15 个接口契约）。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  BoxKind,
  CreateLetterRequest,
  LetterDetail,
  ListEventsResponse,
  ListLettersResponse,
  OpenResponse,
  RecallResponse,
  ReplyLetterRequest,
  ReplyResponse,
  SealLetterRequest,
  SealResponse,
  SendResponse,
  ThreadResponse,
  UpdateLetterRequest,
} from '@chisu/shared-types';

import { http, type NormalizedApiError } from '../../lib/http';
import { queryKeys } from '../../lib/query-client';

/** 列表参数。 */
export interface ListLettersArgs {
  box: BoxKind;
  cursor?: string | null;
  limit?: number;
}

/** 列表查询（GET /letters?box=...）。 */
export function useLetterList(args: ListLettersArgs, enabled = true) {
  const search = new URLSearchParams({ box: args.box });
  if (args.cursor !== null && args.cursor !== undefined) search.set('cursor', args.cursor);
  if (args.limit !== undefined) search.set('limit', String(args.limit));

  return useQuery<ListLettersResponse, NormalizedApiError>({
    queryKey: queryKeys.letters(args.box),
    queryFn: () => http.get<ListLettersResponse>(`/letters?${search.toString()}`),
    enabled,
  });
}

/**
 * 详情查询（GET /letters/:id）。
 *
 * `refreshKey` 用于"刷新后还原"场景：页面挂载时希望拿到**服务端最新**内容，
 * 因此默认 `staleTime: 0`；测试可显式传入不同的 key 模拟新一次加载。
 */
export function useLetterDetail(letterId: string | null, refreshKey = 0) {
  return useQuery<LetterDetail, NormalizedApiError>({
    queryKey: [...queryKeys.letter(letterId ?? '__none__'), refreshKey],
    queryFn: () => http.get<LetterDetail>(`/letters/${letterId as string}`),
    enabled: letterId !== null && letterId.length > 0,
    staleTime: 0,
  });
}

/** 事件轨迹（GET /letters/:id/events）。 */
export function useLetterEvents(letterId: string | null, enabled = true) {
  return useQuery<ListEventsResponse, NormalizedApiError>({
    queryKey: queryKeys.events(letterId ?? '__none__'),
    queryFn: () => http.get<ListEventsResponse>(`/letters/${letterId as string}/events?order=asc`),
    enabled: enabled && letterId !== null && letterId.length > 0,
  });
}

/** 新建草稿（POST /letters）。 */
export function useCreateLetter() {
  const client = useQueryClient();
  return useMutation<LetterDetail, NormalizedApiError, CreateLetterRequest>({
    mutationFn: (body: CreateLetterRequest) => http.post<LetterDetail>('/letters', body),
    onSuccess: (letter: LetterDetail) => {
      client.setQueryData(queryKeys.letter(letter.id), letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
    },
  });
}

/** 保存草稿（PATCH /letters/:id，带 expectedVersion 乐观锁）。 */
export function useUpdateDraft() {
  const client = useQueryClient();
  return useMutation<LetterDetail, NormalizedApiError, { letterId: string; body: UpdateLetterRequest }>({
    mutationFn: ({ letterId, body }: { letterId: string; body: UpdateLetterRequest }) =>
      http.patch<LetterDetail>(`/letters/${letterId}`, body),
    onSuccess: (letter: LetterDetail) => {
      client.setQueryData(queryKeys.letter(letter.id), letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
    },
  });
}

/** 封装（POST /letters/:id/seal）。 */
export function useSealLetter() {
  const client = useQueryClient();
  return useMutation<SealResponse, NormalizedApiError, { letterId: string; body: SealLetterRequest }>({
    mutationFn: ({ letterId, body }: { letterId: string; body: SealLetterRequest }) =>
      http.post<SealResponse>(`/letters/${letterId}/seal`, body),
    onSuccess: (res: SealResponse) => {
      client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
    },
  });
}

/** 退回编辑（POST /letters/:id/unseal）。 */
export function useUnsealLetter() {
  const client = useQueryClient();
  return useMutation<LetterDetail, NormalizedApiError, { letterId: string; expectedVersion: number }>({
    mutationFn: ({ letterId, expectedVersion }: { letterId: string; expectedVersion: number }) =>
      http.post<LetterDetail>(`/letters/${letterId}/unseal`, { expectedVersion }),
    onSuccess: (letter: LetterDetail) => {
      client.setQueryData(queryKeys.letter(letter.id), letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
    },
  });
}

/** 寄出（POST /letters/:id/send）。 */
export function useSendLetter() {
  const client = useQueryClient();
  return useMutation<SendResponse, NormalizedApiError, { letterId: string; expectedVersion: number }>({
    mutationFn: ({ letterId, expectedVersion }: { letterId: string; expectedVersion: number }) =>
      http.post<SendResponse>(`/letters/${letterId}/send`, { expectedVersion }),
    onSuccess: (res: SendResponse) => {
      client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('sent') });
      void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
    },
  });
}

/** 撤回（POST /letters/:id/recall）。 */
export function useRecallLetter() {
  const client = useQueryClient();
  return useMutation<RecallResponse, NormalizedApiError, { letterId: string }>({
    mutationFn: ({ letterId }: { letterId: string }) =>
      http.post<RecallResponse>(`/letters/${letterId}/recall`, {}),
    onSuccess: (res: RecallResponse) => {
      client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('sent') });
    },
  });
}

/** 拆阅（POST /letters/:id/open）。 */
export function useOpenLetter() {
  const client = useQueryClient();
  return useMutation<OpenResponse, NormalizedApiError, { letterId: string }>({
    mutationFn: ({ letterId }: { letterId: string }) =>
      http.post<OpenResponse>(`/letters/${letterId}/open`, {}),
    onSuccess: (res: OpenResponse) => {
      client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('inbox') });
      void client.invalidateQueries({ queryKey: queryKeys.events(res.letter.id) });
    },
  });
}

/** 建回信草稿（POST /letters/:id/reply）。 */
export function useReplyLetter() {
  const client = useQueryClient();
  return useMutation<ReplyResponse, NormalizedApiError, { letterId: string; body: ReplyLetterRequest }>({
    mutationFn: ({ letterId, body }: { letterId: string; body: ReplyLetterRequest }) =>
      http.post<ReplyResponse>(`/letters/${letterId}/reply`, body),
    onSuccess: (res: ReplyResponse) => {
      client.setQueryData(queryKeys.letter(res.letter.id), res.letter);
      void client.invalidateQueries({ queryKey: queryKeys.letters('drafts') });
      void client.invalidateQueries({ queryKey: queryKeys.thread(res.threadId) });
    },
  });
}

/** 对话串（GET /letters/:id/thread）。 */
export function useThread(letterId: string | null) {
  return useQuery<ThreadResponse, NormalizedApiError>({
    queryKey: queryKeys.thread(letterId ?? '__none__'),
    queryFn: () => http.get<ThreadResponse>(`/letters/${letterId as string}/thread`),
    enabled: letterId !== null && letterId.length > 0,
  });
}
