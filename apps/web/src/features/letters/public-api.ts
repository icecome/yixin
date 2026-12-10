/**
 * 公共信件相关 hooks：发信、编号查信、我的邮箱往来。
 *
 * 与既有 `features/letters/api.ts`（状态机接口）并行存在：
 * - 状态机接口服务注册用户的草稿 / 封装 / 寄出 / 拆阅 / 撤回；
 * - 本文件服务公共发信、编号查信与邮箱往来视图。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CreatePublicLetterRequest,
  CreatePublicLetterResponse,
  MeLetterDetail,
  MeLettersResponse,
  MeThreadResponse,
  PublicLetterView,
} from '@chisu/shared-types';

import { API_BASE, http, type NormalizedApiError } from '../../lib/http';

/** 我的邮箱往来列表参数。 */
export interface MeLettersArgs {
  direction?: 'all' | 'in' | 'out';
  q?: string;
  limit?: number;
}

/** 公共发信（匿名与注册共用；注册态由 http 层自动带 token）。 */
export function useCreatePublicLetter() {
  const client = useQueryClient();
  return useMutation<CreatePublicLetterResponse, NormalizedApiError, CreatePublicLetterRequest>({
    mutationFn: (body: CreatePublicLetterRequest) => http.post<CreatePublicLetterResponse>('/public/letters', body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['me', 'letters'] });
    },
  });
}

/**
 * 上传一张图片附件。
 *
 * 走 FormData 而不是 JSON：图片是二进制，base64 内联会让请求体膨胀 33% 且无法流式。
 * 不使用 http.post（它固定 JSON 序列化），直接 fetch。
 */
export function useUploadAttachment() {
  return useMutation<{ id: string; url: string }, NormalizedApiError, File>({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch(`${API_BASE}/public/attachments`, {
        method: 'POST',
        body: form,
      });
      if (!response.ok) {
        // 服务端错误体是 { error: { code, message, requestId, details } }；
        // 解析失败时回落到通用文案，不让上传失败变成无提示。
        const fallback: NormalizedApiError = {
          error: {
            code: 'VALIDATION_ERROR',
            message: '图片上传失败，请重试',
            requestId: '',
            details: {},
          },
          isNetworkError: false,
          httpStatus: response.status,
        };
        try {
          const body = (await response.json()) as Partial<NormalizedApiError>;
          if (body.error !== undefined && typeof body.error.message === 'string') {
            throw {
              error: { ...fallback.error, ...body.error, message: body.error.message },
              isNetworkError: false,
              httpStatus: response.status,
            } satisfies NormalizedApiError;
          }
        } catch (error) {
          if (typeof error === 'object' && error !== null && 'error' in error) throw error;
        }
        throw fallback;
      }
      return (await response.json()) as { id: string; url: string };
    },
  });
}

/** 凭编号查看单封（公共，不需登录）。 */
export function usePublicLetter(letterNo: string | null) {
  return useQuery<PublicLetterView, NormalizedApiError>({
    queryKey: ['public-letter', letterNo ?? '__none__'],
    queryFn: () => http.get<PublicLetterView>(`/public/letters/${encodeURIComponent(letterNo as string)}`),
    enabled: letterNo !== null && letterNo.length > 0,
    // 编号对应的信内容不会变，命中后无需反复取
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** 我的邮箱往来列表。 */
export function useMeLetters(args: MeLettersArgs, enabled = true) {
  const search = new URLSearchParams();
  if (args.direction !== undefined && args.direction !== 'all') search.set('direction', args.direction);
  if (args.q !== undefined && args.q.trim().length > 0) search.set('q', args.q.trim());
  if (args.limit !== undefined) search.set('limit', String(args.limit));
  const query = search.toString();

  return useQuery<MeLettersResponse, NormalizedApiError>({
    queryKey: ['me', 'letters', args.direction ?? 'all', args.q ?? ''],
    queryFn: () => http.get<MeLettersResponse>(`/me/letters${query.length > 0 ? `?${query}` : ''}`),
    enabled,
  });
}

/** 注册用户按编号查看（含参与者判定）。 */
export function useMeLetter(letterNo: string | null, enabled = true) {
  return useQuery<MeLetterDetail, NormalizedApiError>({
    queryKey: ['me', 'letter', letterNo ?? '__none__'],
    queryFn: () => http.get<MeLetterDetail>(`/me/letters/${encodeURIComponent(letterNo as string)}`),
    enabled: enabled && letterNo !== null && letterNo.length > 0,
    staleTime: 0,
  });
}

/** 与某个地址的往来串（仅参与者）。 */
export function useMeThread(letterNo: string | null, enabled = true) {
  return useQuery<MeThreadResponse, NormalizedApiError>({
    queryKey: ['me', 'thread', letterNo ?? '__none__'],
    queryFn: () => http.get<MeThreadResponse>(`/me/letters/${encodeURIComponent(letterNo as string)}/thread`),
    enabled: enabled && letterNo !== null && letterNo.length > 0,
    retry: false,
  });
}
