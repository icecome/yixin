/**
 * 桌面网格键盘契约：roving tabindex、方向键导航、F2 只对用户项生效。
 *
 * 对应 PRD 判据：
 * - P0-12「网格内 `[tabindex="0"]` 数量恒为 1，其余 `-1`；`ArrowRight` 后焦点
 *   到同行下一格；`Enter` 触发启动」；
 * - P1-06「选中用户项按 F2 进入行内编辑；内置应用按 F2 无响应」。
 *
 * 为什么必须挂真组件而不是直接调 `handleKeyDown`：焦点是 DOM 事实，
 * 断言 `document.activeElement` 才能证明 roving tabindex 真的搬动了焦点，
 * 只断言 store 里的 `focusedId` 会在「store 改了但节点没 focus」时假绿。
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopGrid } from '../DesktopGrid';
import { useDesktopStore } from '../../../features/desktop/desktop-store';
import type { DesktopItem } from '../../../features/desktop/use-desktop-items';

function builtinItem(key: string, title: string): DesktopItem {
  return {
    id: `builtin:${key}`,
    title,
    target: `/${key}`,
    builtin: true,
    icon: 'M3 3h18v18H3z',
    panelId: null,
    hidden: false,
  };
}

function linkItem(id: string, title: string): DesktopItem {
  return {
    id: `link:${id}`,
    title,
    target: `https://${id}.example.com/`,
    builtin: false,
    icon: null,
    panelId: id,
    hidden: false,
  };
}

/** 四列布局下的一组图标：内置两项 + 用户两项。 */
const ITEMS: readonly DesktopItem[] = [
  builtinItem('compose', '写信'),
  builtinItem('find', '查信'),
  linkItem('p_1', '书签一'),
  linkItem('p_2', '书签二'),
];

interface GridHandlers {
  onActivate: ReturnType<typeof vi.fn>;
  onMenu: ReturnType<typeof vi.fn>;
  onStartRename: ReturnType<typeof vi.fn>;
}

function renderGrid(items: readonly DesktopItem[] = ITEMS): GridHandlers {
  const handlers: GridHandlers = {
    onActivate: vi.fn(),
    onMenu: vi.fn(),
    onStartRename: vi.fn(),
  };
  render(
    <DesktopGrid
      items={items}
      onActivate={handlers.onActivate}
      onMenu={handlers.onMenu}
      onStartRename={handlers.onStartRename}
    />,
  );
  return handlers;
}

beforeEach(() => {
  useDesktopStore.setState({
    focusedId: null,
    lastLaunchId: null,
    columnCount: 4,
    menuOpen: false,
  });
});

describe('P0-12 · 网格语义与 roving tabindex', () => {
  it('网格语义为 grid / row / gridcell', () => {
    renderGrid();
    expect(screen.getByRole('grid', { name: '桌面应用' })).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(1);
    expect(screen.getAllByRole('gridcell')).toHaveLength(ITEMS.length);
  });

  it('任一时刻只有一个 tabindex=0，其余为 -1', () => {
    renderGrid();
    const buttons = screen.getAllByRole('button');
    const zero = buttons.filter((button) => button.getAttribute('tabindex') === '0');
    expect(zero).toHaveLength(1);
    expect(zero[0].getAttribute('data-item-id')).toBe('builtin:compose');

    const minusOne = buttons.filter((button) => button.getAttribute('tabindex') === '-1');
    expect(minusOne).toHaveLength(ITEMS.length - 1);
  });

  it('焦点项变化后 tabindex=0 跟着搬（焦点只在 store 里换人）', () => {
    renderGrid();
    act(() => {
      useDesktopStore.setState({ focusedId: 'link:p_2' });
    });
    const zero = screen
      .getAllByRole('button')
      .filter((button) => button.getAttribute('tabindex') === '0');
    expect(zero).toHaveLength(1);
    expect(zero[0].getAttribute('data-item-id')).toBe('link:p_2');
  });
});

describe('P0-12 · 方向键与启动', () => {
  it('ArrowRight 把焦点移到同行下一格', async () => {
    const user = userEvent.setup();
    renderGrid();
    const grid = screen.getByRole('grid', { name: '桌面应用' });

    screen.getByRole('button', { name: '写信' }).focus();
    await user.keyboard('{ArrowRight}');

    expect(document.activeElement?.getAttribute('data-item-id')).toBe('builtin:find');
    expect(grid.contains(document.activeElement)).toBe(true);
  });

  it('ArrowDown 按列数整行下移（4 列时前进 4 格会越界，停在原地）', async () => {
    const user = userEvent.setup();
    renderGrid();
    screen.getByRole('button', { name: '写信' }).focus();

    await user.keyboard('{ArrowDown}');
    // 只有一行（4 项 4 列），index + 4 越界 → 焦点不动。
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('builtin:compose');
  });

  it('ArrowLeft 在首项处不环绕，焦点停住', async () => {
    const user = userEvent.setup();
    renderGrid();
    screen.getByRole('button', { name: '写信' }).focus();

    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('builtin:compose');
  });

  it('End 跳到末项、Home 回到首项', async () => {
    const user = userEvent.setup();
    renderGrid();
    screen.getByRole('button', { name: '写信' }).focus();

    await user.keyboard('{End}');
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('link:p_2');

    await user.keyboard('{Home}');
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('builtin:compose');
  });

  it('Enter 触发启动（button 原生 click，不重复触发）', async () => {
    const user = userEvent.setup();
    const handlers = renderGrid();
    screen.getByRole('button', { name: '写信' }).focus();

    await user.keyboard('{Enter}');
    expect(handlers.onActivate).toHaveBeenCalledTimes(1);
    expect(handlers.onActivate.mock.calls[0][0].id).toBe('builtin:compose');
  });
});

describe('P1-06 · F2 只对用户添加项生效', () => {
  it('内置应用按 F2 无响应，不进入编辑', async () => {
    const user = userEvent.setup();
    const handlers = renderGrid();
    screen.getByRole('button', { name: '写信' }).focus();

    await user.keyboard('{F2}');
    expect(handlers.onStartRename).not.toHaveBeenCalled();
    // 没有切出输入框：仍渲染 button 而不是 input。
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('用户项按 F2 进入行内编辑', async () => {
    const user = userEvent.setup();
    const handlers = renderGrid();
    screen.getByRole('button', { name: '书签一' }).focus();

    await user.keyboard('{F2}');
    expect(handlers.onStartRename).toHaveBeenCalledTimes(1);
    expect(handlers.onStartRename.mock.calls[0][0].panelId).toBe('p_1');
  });

  it('未传 onStartRename 时按 F2 也不崩（网格仍可用）', async () => {
    const user = userEvent.setup();
    render(
      <DesktopGrid items={ITEMS} onActivate={vi.fn()} onMenu={vi.fn()} />,
    );
    screen.getByRole('button', { name: '书签一' }).focus();
    await user.keyboard('{F2}');
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('link:p_1');
  });
});

describe('P0-12 · 菜单键等价右键', () => {
  it('ContextMenu 键打开菜单并带上当前项', async () => {
    const user = userEvent.setup();
    const handlers = renderGrid();
    screen.getByRole('button', { name: '书签一' }).focus();

    await user.keyboard('{ContextMenu}');
    expect(handlers.onMenu).toHaveBeenCalledTimes(1);
    expect(handlers.onMenu.mock.calls[0][0].panelId).toBe('p_1');
  });

  it('Shift+F10 打开菜单', async () => {
    const user = userEvent.setup();
    const handlers = renderGrid();
    screen.getByRole('button', { name: '书签二' }).focus();

    await user.keyboard('{Shift>}{F10}{/Shift}');
    expect(handlers.onMenu).toHaveBeenCalledTimes(1);
    expect(handlers.onMenu.mock.calls[0][0].panelId).toBe('p_2');
  });
});
