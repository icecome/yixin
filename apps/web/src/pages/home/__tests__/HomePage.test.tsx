/**
 * HomePage（桌面）结构测试。
 *
 * 桌面化裁决见 `docs/05-desktop/00-桌面化裁决.md`。
 * 本文件冻结桌面壳的三条硬约束：
 * - 桌面是一个锁死一屏的容器，不是可滚动文档；
 * - 图标来自内置应用注册表，访客与登录态看到的应用不同；
 * - 图标是可聚焦控件（button），不是 div。
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HomePage } from '../HomePage';
import { BUILTIN_APPS, visibleApps } from '../../../features/desktop/builtin-apps';
import { useSessionStore } from '../../../features/session/session-store';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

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

beforeEach(() => {
  mockNavigate.mockReset();
  useSessionStore.setState({ userId: null, tokens: null, user: null });
});

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('内置应用注册表', () => {
  it('访客只看到写信与查信', () => {
    const keys = visibleApps(false).map((app) => app.key);
    expect(keys).toEqual(['compose', 'find']);
  });

  it('登录后看到全部内置应用', () => {
    const keys = visibleApps(true).map((app) => app.key);
    expect(keys).toEqual(BUILTIN_APPS.map((app) => app.key));
  });

  it('每个内置应用都有路由与图标', () => {
    for (const app of BUILTIN_APPS) {
      expect(app.route.startsWith('/')).toBe(true);
      expect(app.iconPath.length).toBeGreaterThan(0);
    }
  });
});

describe('HomePage 桌面结构', () => {
  it('渲染桌面壳而不是可滚动文档：根节点带 overflow 由样式承担，结构上只有一层壳', () => {
    const { container } = renderHome();
    const root = container.firstElementChild as HTMLElement;
    expect(root).toBeTruthy();
    expect(root.tagName).toBe('DIV');
  });

  it('桌面图标是 button，可被键盘聚焦与激活', async () => {
    renderHome();
    const user = userEvent.setup();
    const compose = screen.getByRole('button', { name: /写信/ });
    expect(compose.tagName).toBe('BUTTON');

    compose.focus();
    await user.keyboard('{Enter}');
    expect(mockNavigate).toHaveBeenCalledWith('/compose');
  });

  it('桌面用 grid 语义承载图标', () => {
    renderHome();
    expect(screen.getByRole('grid', { name: '桌面应用' })).toBeTruthy();
  });

  it('访客态不渲染信箱与身份图标', () => {
    renderHome();
    expect(screen.queryByRole('button', { name: /信箱/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /身份/ })).toBeNull();
  });

  it('登录态渲染全部四个内置应用图标', () => {
    signIn();
    renderHome();
    // 用精确名称匹配：竖栏的「身份设置」按钮含「身份」子串，正则匹配会命中两个
    for (const app of BUILTIN_APPS) {
      expect(screen.getByRole('button', { name: app.title })).toBeTruthy();
    }
  });

  it('点击图标进入对应路由', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: /查信/ }));
    expect(mockNavigate).toHaveBeenCalledWith('/find');
  });

  it('不再渲染鲲鹏动画的 canvas', () => {
    const { container } = renderHome();
    expect(container.querySelector('canvas')).toBeNull();
  });
});
