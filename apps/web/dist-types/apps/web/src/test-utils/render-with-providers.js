import { jsx as _jsx } from "react/jsx-runtime";
/**
 * 页面级测试的公共工具：内存路由 + QueryClient + 假 fetch。
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
/**
 * 渲染带路由与 QueryClient 的组件树。
 *
 * @param routes 路由描述列表。
 * @param initialPath 初始路径。
 * @returns Testing Library 的渲染结果。
 */
export function renderWithProviders(routes, initialPath) {
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });
    return render(_jsx(QueryClientProvider, { client: client, children: _jsx(MemoryRouter, { initialEntries: [initialPath], future: { v7_startTransition: true, v7_relativeSplatPath: true }, children: _jsx(Routes, { children: routes.map((route) => (_jsx(Route, { path: route.path, element: route.element }, route.path))) }) }) }));
}
/** 构造 JSON Response。 */
export function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req_test' },
    });
}
