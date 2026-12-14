/**
 * useDesktopItems 单测。
 *
 * 冻结三条产品规则（PRD P0-07 / P1-04）：
 * - 访客态只出 `guestVisible` 的内置应用，`inbox` / `profile` 既不在
 *   桌面网格、也不在启动菜单、更不在 DOM 里——「隐藏」与「不渲染」
 *   是两种效果，端到端与读屏都只看得到后者；
 * - 登录态出全部内置应用；
 * - 书签按 `placement` 分流：`desktop` 且未 `hidden` 才进网格，
 *   但 `menu` 必须拿到全部书签（隐藏只作用于桌面，否则「隐藏」不可逆）。
 *
 * 断言 DOM 而不只断言 hook 返回值：P0-07 的判据是「不在 DOM」。只测返回值
 * 的话，组件层完全可能拿到过滤后的列表又渲染一遍全量图标，那种缺陷在这个
 * 层面看不见。
 *
 * 有数据的用例直接预填 QueryClient 缓存，不走 fetch：这样数据在首帧就位，
 * 不产生「渲染后再来一次异步状态更新」的 act 警告，也省掉等待。只有一个
 * 用例真正需要观察请求行为，它才用 fetch 假实现。
 */
import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PanelItem } from '@chisu/shared-types';

import { DesktopShell } from '../../../components/DesktopShell/DesktopShell';
import { useDesktopStore } from '../desktop-store';
import { useDesktopItems } from '../use-desktop-items';
import { useSessionStore } from '../../session/session-store';
import { queryKeys } from '../../../lib/query-client';
import {
  makePanelItem,
  makePanelItemsByPlacement,
  makePanelList,
  makeTestQueryClient,
  panelFetchMock,
  renderWithDesktopShell,
} from '../../../test-utils/render-with-providers';

/** 写入登录态：只要 access token 非空即视为已登录。 */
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

/** 把 hook 结果渲染成可断言的文本，避免为测 hook 引入额外的 renderHook 依赖。 */
function DesktopItemsProbe(): ReactElement {
  const items = useDesktopItems();
  return (
    <div>
      <span data-testid="authenticated">{String(items.authenticated)}</span>
      <span data-testid="desktop-ids">{items.desktop.map((item) => item.id).join(',')}</span>
      <span data-testid="menu-ids">{items.menu.map((item) => item.id).join(',')}</span>
      <span data-testid="dock-targets">{items.dock.map((item) => item.target).join(',')}</span>
    </div>
  );
}

/** 预填面板列表缓存，返回可注入的 client。 */
function clientWith(items: PanelItem[]) {
  const client = makeTestQueryClient();
  client.setQueryData(queryKeys.panelItems, makePanelList(items));
  return client;
}

describe('useDesktopItems', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(panelFetchMock([]));
    useSessionStore.setState({ userId: null, tokens: null, user: null });
    useDesktopStore.getState().resetTransient();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('访客态的桌面只有写信与查信', () => {
    renderWithDesktopShell(<DesktopItemsProbe />);
    expect(screen.getByTestId('authenticated').textContent).toBe('false');
    expect(screen.getByTestId('desktop-ids').textContent).toBe('builtin:compose,builtin:find');
  });

  it('访客态的启动菜单同样不含信箱与身份', () => {
    renderWithDesktopShell(<DesktopItemsProbe />);
    const menuIds = screen.getByTestId('menu-ids').textContent ?? '';
    expect(menuIds).not.toContain('builtin:inbox');
    expect(menuIds).not.toContain('builtin:profile');
  });

  it('访客态桌面壳里不存在信箱与身份按钮（P0-07 判据）', () => {
    renderWithDesktopShell(<DesktopShell />);
    expect(screen.queryByRole('button', { name: /信箱/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /身份/ })).toBeNull();
    expect(screen.getByRole('button', { name: /写信/ })).toBeTruthy();
  });

  it('访客不请求面板接口', () => {
    renderWithDesktopShell(<DesktopItemsProbe />);
    const called = fetchMock.mock.calls.some((call) => {
      const input = call[0] as RequestInfo | URL;
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return url.includes('/panel/');
    });
    expect(called).toBe(false);
  });

  it('登录态渲染全部四个内置应用', () => {
    signIn();
    renderWithDesktopShell(<DesktopItemsProbe />);
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('desktop-ids').textContent).toBe(
      'builtin:compose,builtin:find,builtin:inbox,builtin:profile',
    );
  });

  it('访客停靠项指向登录页', () => {
    renderWithDesktopShell(<DesktopItemsProbe />);
    expect(screen.getByTestId('dock-targets').textContent).toBe('/login');
  });

  it('登录态停靠项指向身份页', () => {
    signIn();
    renderWithDesktopShell(<DesktopItemsProbe />);
    expect(screen.getByTestId('dock-targets').textContent).toBe('/profile');
  });

  it('桌面书签进网格，菜单书签不进网格', () => {
    signIn();
    const client = clientWith([
      makePanelItem({ id: 'p_desk', title: '桌面书签', placement: 'desktop' }),
      makePanelItem({ id: 'p_menu', title: '菜单书签', placement: 'menu' }),
    ]);
    renderWithDesktopShell(<DesktopItemsProbe />, '/', { client });
    const desktopIds = screen.getByTestId('desktop-ids').textContent ?? '';
    expect(desktopIds).toContain('link:p_desk');
    expect(desktopIds).not.toContain('link:p_menu');
    expect(screen.getByTestId('menu-ids').textContent).toContain('link:p_menu');
  });

  it('隐藏的书签留在菜单里，但不进桌面网格', () => {
    signIn();
    const client = clientWith([
      makePanelItem({ id: 'p_hidden', title: '隐藏书签', hidden: true }),
    ]);
    renderWithDesktopShell(<DesktopItemsProbe />, '/', { client });
    expect(screen.getByTestId('menu-ids').textContent).toContain('link:p_hidden');
    expect(screen.getByTestId('desktop-ids').textContent).not.toContain('link:p_hidden');
  });

  it('书签按服务端顺序追加在内置应用之后', () => {
    signIn();
    const client = clientWith(makePanelItemsByPlacement('desktop', 3));
    renderWithDesktopShell(<DesktopItemsProbe />, '/', { client });
    const ids = (screen.getByTestId('desktop-ids').textContent ?? '').split(',');
    expect(ids.slice(0, 4)).toEqual([
      'builtin:compose',
      'builtin:find',
      'builtin:inbox',
      'builtin:profile',
    ]);
    expect(ids.slice(4)).toEqual(['link:p_desktop_0', 'link:p_desktop_1', 'link:p_desktop_2']);
  });
});
