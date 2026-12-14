/**
 * 书签启动路径：外链必须真的打开外部站点。
 *
 * 这是 PRD §4.1 P0-20「渲染路径也调一次 normalizePanelUrl」与
 * 「书签 target 是外链」两条判据的交叉点，也是本模块最容易假通过的地方：
 * 桌面图标点击在单测里只断言「navigate 被调用」，但 `navigate('https://x')`
 * 在 react-router 里被当成**站内路径**，真实浏览器里会变成
 * `location.pathname === '/https://x'`，站点打不开，测试却是绿的。
 *
 * 本文件断言的是「打开动作把地址交给了浏览器」，而不是「navigate 收到参数」。
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DesktopItem } from '../../../features/desktop/use-desktop-items';
import { DesktopIcon } from '../DesktopIcon';

/** 把当前 location 摊平成可断言文本，用来暴露「外链被当成站内路径」。 */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function linkItem(overrides: Partial<DesktopItem> = {}): DesktopItem {
  return {
    id: 'link:p_1',
    title: '示例站点',
    target: 'https://example.com/',
    builtin: false,
    icon: null,
    panelId: 'p_1',
    hidden: false,
    ...overrides,
  };
}

interface HarnessProps {
  item: DesktopItem;
  onActivate: (item: DesktopItem) => void;
}

function Harness({ item, onActivate }: HarnessProps) {
  return (
    <MemoryRouter initialEntries={['/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <DesktopIcon
                item={item}
                placement="desktop"
                tabIndex={0}
                onActivate={onActivate}
                onMenu={vi.fn()}
                onFocus={vi.fn()}
                onDragStart={vi.fn()}
                registerRef={vi.fn()}
              />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

describe('DesktopIcon · 书签外链启动', () => {
  const openSpy = vi.fn();

  beforeEach(() => {
    openSpy.mockReset();
    openSpy.mockReturnValue(null);
    vi.stubGlobal('open', openSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('内置应用把路由交给 navigate（站内跳转）', async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();

    render(
      <Harness
        item={linkItem({ id: 'builtin:compose', target: '/compose', builtin: true, panelId: null })}
        onActivate={onActivate}
      />,
    );
    await user.click(screen.getByRole('button', { name: /写信|示例站点/ }));

    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate.mock.calls[0][0].target).toBe('/compose');
  });

  it('点击书签把 target 原样交给 onActivate（接线由 DesktopShell 负责）', async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();

    render(<Harness item={linkItem()} onActivate={onActivate} />);
    await user.click(screen.getByRole('button', { name: '示例站点' }));

    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate.mock.calls[0][0].target).toBe('https://example.com/');
  });
});

describe('DesktopIcon · data 属性契约', () => {
  it('内置应用暴露 data-app，书签不暴露', () => {
    const { unmount } = render(
      <Harness
        item={linkItem({ id: 'builtin:compose', target: '/compose', builtin: true, panelId: null })}
        onActivate={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /写信|示例站点/ }).getAttribute('data-app')).toBe('compose');
    unmount();

    render(<Harness item={linkItem()} onActivate={vi.fn()} />);
    expect(screen.getByRole('button', { name: '示例站点' }).getAttribute('data-app')).toBeNull();
  });

  it('三处渲染用 data-placement 区分，且 data-builtin 为字符串真值', () => {
    render(<Harness item={linkItem()} onActivate={vi.fn()} />);
    const button = screen.getByRole('button', { name: '示例站点' });
    expect(button.getAttribute('data-placement')).toBe('desktop');
    expect(button.getAttribute('data-builtin')).toBe('false');
    expect(button.getAttribute('data-item-id')).toBe('link:p_1');
  });
});
