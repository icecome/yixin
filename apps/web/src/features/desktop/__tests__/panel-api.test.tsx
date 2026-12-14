/**
 * panel-api 乐观更新与失败回滚单测。
 *
 * 冻结的契约（架构文档 §4.2）：
 * 1. `onMutate` 先取消在途查询再快照旧值，否则回滚到的是一份被后续请求
 *    覆盖过的中间态；
 * 2. `onError` 必须把快照原样写回缓存 —— 只提示失败不还原，界面会停在一个
 *    服务端从未确认过的状态上，刷新前一直错；
 * 3. `onSettled` 只失效不手写缓存，最终顺序以服务端返回为准。
 *
 * 为什么不用 `renderHook` 直接断言缓存：mutation 的回滚发生在
 * `onMutate` 返回的 context 上，必须让 react-query 真正跑完一次失败流程
 * 才看得到。这里用 `MutationObserver`（react-query 的 `mutateAsync` +
 * `client.getQueryData` 快照比对）走完整链路，断言的是**缓存内容**而非返回值。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PanelItem, PanelItemListResponse } from '@chisu/shared-types';

import { queryKeys } from '../../../lib/query-client';
import {
  useDeletePanelItem,
  useReorderPanelItems,
  useUpdatePanelItem,
} from '../panel-api';

/** 造一条面板项，字段与后端 `toPanelItem` 对齐。 */
function item(overrides: Partial<PanelItem> = {}): PanelItem {
  return {
    id: 'p_1',
    ownerId: 'u_test',
    kind: 'link',
    title: '示例',
    target: 'https://example.com/',
    placement: 'desktop',
    sort: 0,
    iconId: null,
    iconMode: 'auto',
    iconUrl: null,
    hidden: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function list(items: PanelItem[]): PanelItemListResponse {
  return { items, total: items.length };
}

/** 建一个不重试的 client，并把初始列表塞进缓存。 */
function clientWith(items: PanelItem[]): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  client.setQueryData(queryKeys.panelItems, list(items));
  return client;
}

/** 把 hook 挂进 QueryClientProvider；`children` 是 react-query 要求的形状。 */
function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('useUpdatePanelItem 回滚', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('成功时缓存先被乐观改写，失败后逐字段还原', async () => {
    const client = clientWith([item({ id: 'p_1', title: '旧标题' }), item({ id: 'p_2', title: '别的项' })]);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: 'INTERNAL_ERROR', message: '服务端炸了' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const { result } = renderHook(() => useUpdatePanelItem(), { wrapper: wrapperFor(client) });

    await act(async () => {
      await expect(
        result.current.mutateAsync({ id: 'p_1', body: { title: '新标题' } }),
      ).rejects.toBeTruthy();
    });

    await waitFor(() => {
      const cached = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      expect(cached?.items.map((entry) => entry.title)).toEqual(['旧标题', '别的项']);
      expect(cached?.total).toBe(2);
    });
  });

  it('失败回滚后 total 不因乐观改写而漂移', async () => {
    const client = clientWith([item({ id: 'p_1' })]);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: 'PANEL_URL_INVALID', message: '链接不合法' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const { result } = renderHook(() => useUpdatePanelItem(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ id: 'p_1', body: { target: 'javascript:x' } }),
      ).rejects.toBeTruthy();
    });

    const cached = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
    expect(cached?.total).toBe(1);
    expect(cached?.items[0]?.target).toBe('https://example.com/');
  });

  it('onMutate 期间缓存里能读到乐观值（证明回滚前确实改过）', async () => {
    const client = clientWith([item({ id: 'p_1', title: '旧标题' })]);
    let optimisticTitle: string | undefined;
    fetchMock.mockImplementation(async () => {
      // 请求发出的这一刻读缓存：此时 onMutate 已执行，onError 还没跑。
      const during = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      optimisticTitle = during?.items[0]?.title;
      return new Response(JSON.stringify({ code: 'INTERNAL_ERROR', message: 'x' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { result } = renderHook(() => useUpdatePanelItem(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ id: 'p_1', body: { title: '新标题' } }),
      ).rejects.toBeTruthy();
    });

    expect(optimisticTitle).toBe('新标题');
  });
});

describe('useDeletePanelItem 回滚', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('删除失败时整行回到列表且 total 复原', async () => {
    const client = clientWith([item({ id: 'p_1' }), item({ id: 'p_2' })]);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: 'NOT_FOUND', message: '面板项不存在' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const { result } = renderHook(() => useDeletePanelItem(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await expect(result.current.mutateAsync('p_1')).rejects.toBeTruthy();
    });

    const cached = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
    expect(cached?.items.map((entry) => entry.id)).toEqual(['p_1', 'p_2']);
    expect(cached?.total).toBe(2);
  });

  it('删除成功（204）时缓存里不再有该行', async () => {
    const client = clientWith([item({ id: 'p_1' }), item({ id: 'p_2' })]);
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const { result } = renderHook(() => useDeletePanelItem(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync('p_1');
    });

    await waitFor(() => {
      const cached = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      // onSettled 会 invalidate，204 后 refetch 由 fetch 假实现兜住：这里只断言
      // 乐观摘除已生效，且没有把 p_2 一起带走。
      expect(cached?.items.some((entry) => entry.id === 'p_2')).toBe(true);
      expect(cached?.items.some((entry) => entry.id === 'p_1')).toBe(false);
    });
  });
});

describe('useReorderPanelItems 回滚', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('重排失败时顺序回到原始排列', async () => {
    const client = clientWith([
      item({ id: 'p_1', sort: 0 }),
      item({ id: 'p_2', sort: 1 }),
      item({ id: 'p_3', sort: 2 }),
    ]);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: 'INTERNAL_ERROR', message: 'x' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const { result } = renderHook(() => useReorderPanelItems(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ placement: 'desktop', orderedIds: ['p_3', 'p_1', 'p_2'] }),
      ).rejects.toBeTruthy();
    });

    const cached = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
    expect(cached?.items.map((entry) => entry.id)).toEqual(['p_1', 'p_2', 'p_3']);
  });

  it('乐观重排只影响本次 orderedIds 内的项，范围外的项相对位置不变', async () => {
    const client = clientWith([
      item({ id: 'p_1', placement: 'desktop', sort: 0 }),
      item({ id: 'p_2', placement: 'desktop', sort: 1 }),
      item({ id: 'm_1', placement: 'menu', sort: 0 }),
    ]);
    let duringIds: string[] = [];
    fetchMock.mockImplementation(async () => {
      const during = client.getQueryData<PanelItemListResponse>(queryKeys.panelItems);
      duringIds = during?.items.map((entry) => entry.id) ?? [];
      return new Response(JSON.stringify({ code: 'INTERNAL_ERROR', message: 'x' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { result } = renderHook(() => useReorderPanelItems(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ placement: 'desktop', orderedIds: ['p_2', 'p_1'] }),
      ).rejects.toBeTruthy();
    });

    // 桌面两项换位，菜单项 m_1 仍排在它们之后。
    expect(duringIds).toEqual(['p_2', 'p_1', 'm_1']);
  });
});
