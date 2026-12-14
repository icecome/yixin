/**
 * 页面级测试的公共工具：内存路由 + QueryClient + 假 fetch。
 *
 * 桌面化之后多了两类需求，因此这里再加两组工具：
 * - `renderWithDesktopShell`：把组件挂进「内存路由 + QueryClient + Suspense」，
 *   且**不预设路由表**——桌面壳内部靠 `useNavigate` 跳转，测试只关心它调了谁；
 * - 面板 mock 工厂（`makePanelItem` / `makePanelList` / `panelFetchMock`）：
 *   面板项字段多（12 个），每个用例手写一遍必然漂移，出现「测试里的字段名
 *   与服务端契约不一致」这类只在 CI 才炸的缺陷。
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import { Suspense, type ReactElement, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { PanelItem, PanelItemListResponse, PanelPlacement } from '@chisu/shared-types';

/** 路由挂载点描述。 */
export interface RouteSpec {
  /** 例如 `/letters/:id/edit`。 */
  path: string;
  /** 要渲染的元素。 */
  element: ReactElement;
}

/** 渲染选项。 */
export interface RenderOptions {
  /**
   * 外部注入的 QueryClient。
   *
   * 需要断言缓存内容的用例（乐观更新、回滚）必须自己建 client 再传进来，
   * 否则拿不到那份缓存。
   */
  client?: QueryClient;
}

/**
 * 建一个测试用 QueryClient。
 *
 * 关掉重试：默认的重试会引入指数退避等待，一个失败用例要跑十几秒才报错，
 * 且报错点落在超时而不是断言上，排查成本高得多。
 */
export function makeTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
}

/**
 * 渲染带路由与 QueryClient 的组件树。
 *
 * @param routes 路由描述列表。
 * @param initialPath 初始路径。
 * @param options 见 {@link RenderOptions}。
 * @returns Testing Library 的渲染结果。
 */
export function renderWithProviders(
  routes: RouteSpec[],
  initialPath: string,
  options: RenderOptions = {},
): RenderResult {
  const client = options.client ?? makeTestQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[initialPath]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          {routes.map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * 把任意组件挂进「路由 + QueryClient + Suspense」。
 *
 * 与 `renderWithProviders` 的分工：那个要求显式给出路由表，适合验证
 * 「某个路径渲染某个页面」；这个不预设路由，适合渲染桌面壳这类
 * 内部自带导航、只需断言渲染结果与交互的组件。
 *
 * `Suspense` 包一层是必需的：桌面壳的子组件里没有 lazy，但页面级用例
 * 常把 `DesktopShell` 与懒加载页面放在同一棵树里比较，缺边界会在
 * 首次挂载时直接抛错。
 *
 * @param ui 要渲染的元素。
 * @param initialPath 初始路径，影响 `useLocation` 的返回值。
 * @param options 见 {@link RenderOptions}。
 * @returns Testing Library 的渲染结果。
 */
export function renderWithDesktopShell(
  ui: ReactNode,
  initialPath = '/',
  options: RenderOptions = {},
): RenderResult {
  const client = options.client ?? makeTestQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[initialPath]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Suspense fallback={null}>{ui}</Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** 构造 JSON Response。 */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_test' },
  });
}

/** 带 mock 的 fetch 类型。 */
export type FetchMock = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** `makePanelItem` 的覆写参数。 */
export type PanelItemOverrides = Partial<Omit<PanelItem, 'id'>> & {
  /** 显式指定 id，便于断言「按 id 定位」的分支。 */
  id?: string;
};

/**
 * 造一条面板项。
 *
 * 默认值是「桌面上的一条书签」：`placement: 'desktop'`、`hidden: false`、
 * 有图标。用例只需覆写与自己相关的字段，其余保持稳定，
 * 这样某个字段改名时只会有一个地方要改。
 *
 * @param overrides 覆写字段。
 * @returns 满足 `PanelItem` 契约的完整对象。
 */
export function makePanelItem(overrides: PanelItemOverrides = {}): PanelItem {
  const id = overrides.id ?? 'p_test_1';
  return {
    id,
    ownerId: 'u_test',
    kind: 'link',
    title: '示例书签',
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

/**
 * 造一份面板列表响应。
 *
 * `total` 默认取 `items.length`：服务端返回的 total 是「该用户面板项总数」，
 * 在只有一页数据的测试里两者相等；需要模拟「总数大于本页」时显式传 total。
 *
 * @param items 面板项列表。
 * @param total 覆盖 total。
 * @returns 列表响应。
 */
export function makePanelList(
  items: PanelItem[] = [],
  total?: number,
): PanelItemListResponse {
  return { items, total: total ?? items.length };
}

/** 按 placement 快速造一组书签，用于验证「桌面 / 菜单 / 停靠」分流。 */
export function makePanelItemsByPlacement(
  placement: PanelPlacement,
  count: number,
): PanelItem[] {
  return Array.from({ length: count }, (_, index) =>
    makePanelItem({
      id: `p_${placement}_${String(index)}`,
      title: `${placement} ${String(index)}`,
      target: `https://${placement}${String(index)}.example.com/`,
      placement,
      sort: index,
    }),
  );
}

/**
 * 面板接口的 fetch 假实现。
 *
 * 只接 `/panel/` 前缀，其余路径直接 404 —— 让「用例忘了 mock 某个接口」
 * 表现为一条明确的 404 断言失败，而不是一个静默的空数组导致用例假绿。
 *
 * @param items 列表接口返回的面板项。
 * @returns 可直接 `vi.stubGlobal('fetch', ...)` 的函数。
 */
export function panelFetchMock(items: PanelItem[] = []): FetchMock {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/panel/items')) {
      return jsonResponse(makePanelList(items));
    }
    if (url.includes('/panel/layout')) {
      return jsonResponse({
        ownerId: 'u_test',
        view: 'desktop',
        columns: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: '未 mock 的接口' } }, 404);
  };
}
