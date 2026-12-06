/**
 * 页面级测试的公共工具：内存路由 + QueryClient + 假 fetch。
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/** 路由挂载点描述。 */
export interface RouteSpec {
  /** 例如 `/letters/:id/edit`。 */
  path: string;
  /** 要渲染的元素。 */
  element: ReactElement;
}

/**
 * 渲染带路由与 QueryClient 的组件树。
 *
 * @param routes 路由描述列表。
 * @param initialPath 初始路径。
 * @returns Testing Library 的渲染结果。
 */
export function renderWithProviders(
  routes: RouteSpec[],
  initialPath: string,
): RenderResult {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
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

/** 构造 JSON Response。 */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_test' },
  });
}

/** 带 mock 的 fetch 类型。 */
export type FetchMock = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
