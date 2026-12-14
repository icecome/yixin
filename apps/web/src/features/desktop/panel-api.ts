/**
 * 面板相关 TanStack Query hooks（对应后端 `/api/v1/panel/*` 七个端点）。
 *
 * 写操作的失败回滚策略见 `docs/05-desktop/09-架构设计与任务分解.md` §4.2：
 * `onMutate` 先 `cancelQueries` 再快照旧值，`onError` 用快照回滚，
 * `onSettled` 只 `invalidateQueries` 不手写缓存——服务端 `sort` 可能与
 * 前端推测不同，最终顺序以服务端返回为准。
 *
 * 访客不请求列表：`enabled` 由调用方传登录态，`enabled: false` 时
 * react-query 不发请求，`useDesktopItems` 自然退化为只有内置应用。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CreatePanelItemRequest,
  PanelIconUploadResponse,
  PanelItem,
  PanelItemListResponse,
  PanelLayout,
  ReorderPanelItemsRequest,
  UpdatePanelItemRequest,
  UpdatePanelLayoutRequest,
} from '@chisu/shared-types';

import { API_BASE, http, makeLocalApiError, type NormalizedApiError } from '../../lib/http';
import { queryKeys } from '../../lib/query-client';
import { useSessionStore } from '../session/session-store';

/** 面板项列表（GET /panel/items）。 */
export function usePanelItems(enabled: boolean) {
  return useQuery<PanelItemListResponse, NormalizedApiError>({
    queryKey: queryKeys.panelItems,
    queryFn: () => http.get<PanelItemListResponse>('/panel/items'),
    enabled,
    // 面板数据只在用户自己的操作后变化，30 秒内重复挂载不重取。
    staleTime: 30_000,
  });
}

/** 布局偏好（GET /panel/layout）。 */
export function usePanelLayout(enabled: boolean) {
  return useQuery<PanelLayout, NormalizedApiError>({
    queryKey: queryKeys.panelLayout,
    queryFn: () => http.get<PanelLayout>('/panel/layout'),
    enabled,
  });
}

/**
 * 新增书签（POST /panel/items）。
 *
 * 不做乐观更新：新项的 id 由服务端生成，前端无法提前给出稳定 id，
 * 乐观插入会在 `onSettled` 重新取列表时造成「同一项出现两次」的闪烁。
 */
export function useCreatePanelItem() {
  const client = useQueryClient();
  return useMutation<PanelItem, NormalizedApiError, CreatePanelItemRequest>({
    mutationFn: (body: CreatePanelItemRequest) => http.post<PanelItem>('/panel/items', body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.panelItems });
    },
  });
}

/** 更新面板项时携带的变量。 */
export interface UpdatePanelItemVars {
  id: string;
  body: UpdatePanelItemRequest;
}

/** 回滚用的缓存快照。 */
interface ListSnapshot {
  previous: PanelItemListResponse | undefined;
}

/**
 * 改标题 / 链接 / placement / hidden / icon（PATCH /panel/items/:id）。
 *
 * placement 变更会同时改变桌面与菜单两处的可见性，因此乐观值只改这一行，
 * 两处列表都由 `useDesktopItems` 从同一份数据派生，不会出现两套口径。
 */
export function useUpdatePanelItem() {
  const client = useQueryClient();
  return useMutation<PanelItem, NormalizedApiError, UpdatePanelItemVars, ListSnapshot>({
    mutationFn: ({ id, body }: UpdatePanelItemVars) =>
      http.patch<PanelItem>(`/panel/items/${id}`, body),
    onMutate: async ({ id, body }: UpdatePanelItemVars): Promise<ListSnapshot> => {
      await client.cancelQueries({ queryKey: queryKeys.panelItems });
      const previous = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      if (previous !== undefined) {
        client.setQueryData<PanelItemListResponse>(queryKeys.panelItems, {
          items: previous.items.map((item: PanelItem) =>
            item.id === id ? { ...item, ...body } : item,
          ),
          total: previous.total,
        });
      }
      return { previous };
    },
    onError: (_error, _vars, context): void => {
      if (context?.previous !== undefined) {
        client.setQueryData(queryKeys.panelItems, context.previous);
      }
    },
    onSettled: (): void => {
      void client.invalidateQueries({ queryKey: queryKeys.panelItems });
    },
  });
}

/**
 * 删除书签（DELETE /panel/items/:id，返回 204）。
 *
 * 乐观地从列表里摘掉这一行；失败时整份回滚。
 */
export function useDeletePanelItem() {
  const client = useQueryClient();
  return useMutation<void, NormalizedApiError, string, ListSnapshot>({
    mutationFn: (id: string) => http.delete<void>(`/panel/items/${id}`),
    onMutate: async (id: string): Promise<ListSnapshot> => {
      await client.cancelQueries({ queryKey: queryKeys.panelItems });
      const previous = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      if (previous !== undefined) {
        client.setQueryData<PanelItemListResponse>(queryKeys.panelItems, {
          items: previous.items.filter((item: PanelItem) => item.id !== id),
          total: Math.max(0, previous.total - 1),
        });
      }
      return { previous };
    },
    onError: (_error, _id, context): void => {
      if (context?.previous !== undefined) {
        client.setQueryData(queryKeys.panelItems, context.previous);
      }
    },
    onSettled: (): void => {
      void client.invalidateQueries({ queryKey: queryKeys.panelItems });
    },
  });
}

/**
 * 拖拽后提交整个顺序（PATCH /panel/items/reorder）。
 *
 * 服务端按数组下标写 sort，因此乐观值就是把目标顺序套进同 placement 的那一段；
 * 响应体带回完整列表，成功时直接写缓存省一次往返。
 */
export function useReorderPanelItems() {
  const client = useQueryClient();
  return useMutation<
    PanelItemListResponse,
    NormalizedApiError,
    ReorderPanelItemsRequest,
    ListSnapshot
  >({
    mutationFn: (body: ReorderPanelItemsRequest) =>
      http.patch<PanelItemListResponse>('/panel/items/reorder', body),
    onMutate: async (vars: ReorderPanelItemsRequest): Promise<ListSnapshot> => {
      await client.cancelQueries({ queryKey: queryKeys.panelItems });
      const previous = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      if (previous !== undefined) {
        const rank = new Map<string, number>(vars.orderedIds.map((id, index) => [id, index]));
        const next = [...previous.items];
        next.sort((a: PanelItem, b: PanelItem) => {
          const ra = rank.get(a.id);
          const rb = rank.get(b.id);
          // 不在本次重排范围内的项（另一个 placement）保持原相对位置
          if (ra === undefined && rb === undefined) return 0;
          if (ra === undefined) return 1;
          if (rb === undefined) return -1;
          return ra - rb;
        });
        client.setQueryData<PanelItemListResponse>(queryKeys.panelItems, {
          items: next,
          total: previous.total,
        });
      }
      return { previous };
    },
    onError: (_error, _vars, context): void => {
      if (context?.previous !== undefined) {
        client.setQueryData(queryKeys.panelItems, context.previous);
      }
    },
    onSuccess: (data: PanelItemListResponse): void => {
      client.setQueryData(queryKeys.panelItems, data);
    },
    onSettled: (): void => {
      void client.invalidateQueries({ queryKey: queryKeys.panelItems });
    },
  });
}

/** 写入布局偏好（PATCH /panel/layout）。 */
export function useUpdatePanelLayout() {
  const client = useQueryClient();
  return useMutation<PanelLayout, NormalizedApiError, UpdatePanelLayoutRequest>({
    mutationFn: (body: UpdatePanelLayoutRequest) => http.patch<PanelLayout>('/panel/layout', body),
    onSuccess: (data: PanelLayout): void => {
      client.setQueryData(queryKeys.panelLayout, data);
    },
  });
}

/**
 * 上传图标（POST /panel/icons，multipart）。
 *
 * 走 `fetch` 而不是 `http.post`：`http` 会把 body 当 JSON 序列化，
 * 而 multipart 的 boundary 必须由浏览器在发送时生成，手工拼 Content-Type 会破坏它。
 * 认证沿用 `http` 的既有约定（token 走 Authorization，开发态回退 x-dev-user）。
 */
export function useUploadPanelIcon() {
  const client = useQueryClient();
  return useMutation<PanelIconUploadResponse, NormalizedApiError, File>({
    mutationFn: async (file: File): Promise<PanelIconUploadResponse> => {
      const form = new FormData();
      form.append('file', file);
      let response: Response;
      try {
        response = await fetch(`${API_BASE}/panel/icons`, {
          method: 'POST',
          body: form,
          headers: authHeaders(),
        });
      } catch {
        throw makeLocalApiError('ICON_UPLOAD_FAILED', '网络异常，图标未上传');
      }
      if (!response.ok) {
        throw makeLocalApiError(
          'ICON_UPLOAD_FAILED',
          `图标上传失败（HTTP ${String(response.status)}）`,
          {},
          response.status,
        );
      }
      return (await response.json()) as PanelIconUploadResponse;
    },
    onSuccess: (): void => {
      void client.invalidateQueries({ queryKey: queryKeys.panelItems });
    },
  });
}

/**
 * 上传接口的认证头。
 *
 * `http` 的 `buildHeaders` 未导出，而 multipart 不能走 `http.post`（见上），
 * 因此按同一规则从会话 store 现取一次：Bearer 优先，无 token 时开发态回退 `x-dev-user`。
 * 只读 store 的 getState，不订阅，避免上传过程引发额外重渲染。
 */
function authHeaders(): Record<string, string> {
  const { tokens, userId } = useSessionStore.getState();
  if (tokens !== null && tokens.accessToken.length > 0) {
    return { Authorization: `Bearer ${tokens.accessToken}` };
  }
  if (userId !== null && userId.length > 0) {
    return { 'x-dev-user': userId };
  }
  return {};
}
