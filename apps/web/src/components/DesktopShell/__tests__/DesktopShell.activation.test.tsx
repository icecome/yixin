/**
 * 桌面壳层的启动路径：外链与站内路由必须走两条不同的出口。
 *
 * 组件层的 `DesktopIcon.activation.test.tsx` 只证明「书签把 target 原样交出去」，
 * 那一条在缺陷存在时同样为真 —— 缺陷在接收方：`DesktopShell` 曾对所有项无条件
 * 调 `navigate(item.target)`，书签的 `https://…` 被 react-router 拼成
 * `/https://…`，真实浏览器里点书签直接 404。
 *
 * 因此本文件断言的是桌面壳自己的分流结果：
 * - 内置应用 → `location.pathname` 变成目标路由，且浏览器没有被要求开新页；
 * - 书签 → `window.open` 收到归一化后的地址，且 `location` 停在原处；
 * - 非法地址 → 不开新页、不导航，并给出「这个链接地址无效」的提示。
 */
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PanelItem } from '@chisu/shared-types';

import { DesktopShell } from '../DesktopShell';
import { useSessionStore } from '../../../features/session/session-store';
import {
  jsonResponse,
  makePanelItem,
  makePanelList,
  renderWithDesktopShell,
  type FetchMock,
} from '../../../test-utils/render-with-providers';

/** 摊平当前 location，用来暴露「外链被当成站内路径」。 */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

/** 写入登录态：书签只在登录态下进入桌面网格。 */
function signIn(): void {
  useSessionStore.setState({
    userId: 'u_test',
    tokens: {
      tokenType: 'Bearer',
      accessToken: 'token',
      accessTokenExpiresAt: '2026-12-13T23:00:00.000Z',
      refreshToken: 'refresh',
      refreshTokenExpiresAt: '2027-01-12T22:00:00.000Z',
    },
    user: null,
  });
}

/**
 * 面板与信件两个接口的假实现。
 *
 * 不直接用 `panelFetchMock`：它对未 mock 的路径一律 404，状态浮层的 `/letters`
 * 会因此进错误态并打印请求噪音。这里显式补一条空列表，让用例的失败点
 * 只可能落在启动路径上。
 */
function shellFetchMock(items: PanelItem[]): FetchMock {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/panel/items')) return jsonResponse(makePanelList(items));
    if (url.includes('/panel/layout')) {
      return jsonResponse({
        ownerId: 'u_test',
        view: 'desktop',
        columns: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
    }
    if (url.includes('/letters')) return jsonResponse({ items: [], nextCursor: null });
    return jsonResponse({ error: { code: 'NOT_FOUND', message: '未 mock 的接口' } }, 404);
  };
}

describe('DesktopShell · 启动分流', () => {
  const openSpy = vi.fn();

  beforeEach(() => {
    useSessionStore.setState({ userId: null, tokens: null, user: null });
    openSpy.mockReset();
    openSpy.mockReturnValue(null);
    vi.stubGlobal('open', openSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  it('内置应用交给站内路由，不开新窗口', async () => {
    vi.stubGlobal('fetch', shellFetchMock([]));
    const user = userEvent.setup();
    renderWithDesktopShell(
      <>
        <DesktopShell />
        <LocationProbe />
      </>,
    );

    await user.click(screen.getByRole('button', { name: '写信' }));

    expect(screen.getByTestId('location').textContent).toBe('/compose');
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('书签交给浏览器新开页，站内 location 不动', async () => {
    signIn();
    vi.stubGlobal(
      'fetch',
      shellFetchMock([makePanelItem({ id: 'p_bookmark', title: '示例书签', target: 'https://example.com/' })]),
    );
    const user = userEvent.setup();
    renderWithDesktopShell(
      <>
        <DesktopShell />
        <LocationProbe />
      </>,
    );

    const bookmark = await screen.findByRole('button', { name: '示例书签' });
    await user.click(bookmark);

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
    expect(screen.getByTestId('location').textContent).toBe('/');
  });

  it('地址非法的书签不导航、不开新页，并提示地址无效', async () => {
    signIn();
    // 服务端会拒收这种 target；本用例直接把它放进列表，模拟历史数据里已存在的坏地址。
    vi.stubGlobal(
      'fetch',
      shellFetchMock([makePanelItem({ id: 'p_bad', title: '坏链接', target: 'javascript:alert(1)' })]),
    );
    const user = userEvent.setup();
    renderWithDesktopShell(
      <>
        <DesktopShell />
        <LocationProbe />
      </>,
    );

    const bookmark = await screen.findByRole('button', { name: '坏链接' });
    await user.click(bookmark);

    expect(openSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('location').textContent).toBe('/');
    expect(await screen.findByText('这个链接地址无效')).toBeTruthy();
  });
});
