/**
 * ContextMenu 单测：冻结右键菜单的条目矩阵与关闭契约。
 *
 * 条目矩阵（交互规范 §3.1）：
 * - 内置应用只有「打开」——内置应用不落库，钉桌面与移除无处持久化，
 *   渲染出来就是点了没反应的死项；
 * - 用户项按手柄可用性追加，缺手柄即不渲染对应条目；
 * - 「从桌面移除，仍可在启动菜单找到」与「永久删除，不可恢复」是两件事，
 *   文案不可合并，后者必须带 danger 视觉降权。
 *
 * 关闭契约：Esc 先 `preventDefault` + `stopPropagation` 再关闭 —— 桌面壳与
 * AppView 都在 document 上听 Esc，不吞掉会连锁触发两次关闭；Tab 直接关闭
 * 并把焦点交回页面；点击菜单外同样关闭。
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DesktopItem } from '../../../features/desktop/use-desktop-items';
import { ContextMenu, type ContextMenuProps } from '../ContextMenu';

/** 内置应用项。 */
function builtinItem(overrides: Partial<DesktopItem> = {}): DesktopItem {
  return {
    id: 'builtin:compose',
    title: '写信',
    target: '/compose',
    builtin: true,
    icon: null,
    panelId: null,
    hidden: false,
    ...overrides,
  };
}

/** 用户书签项。 */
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

/** 全套手柄，模拟 DesktopShell 在桌面位置的真实接线。 */
function desktopHandlers() {
  return {
    onClose: vi.fn(),
    onOpen: vi.fn(),
    onPin: vi.fn(),
    onUnpin: vi.fn(),
    onRename: vi.fn(),
    onEditLink: vi.fn(),
    onToggleHidden: vi.fn(),
    onDelete: vi.fn(),
  } satisfies Omit<ContextMenuProps, 'target'>;
}

function renderMenu(
  item: DesktopItem,
  placement: 'desktop' | 'menu' | 'dock',
  handlers: Omit<ContextMenuProps, 'target'>,
) {
  return render(
    <ContextMenu target={{ item, placement, point: { x: 100, y: 100 } }} {...handlers} />,
  );
}

/** 菜单项文案列表，用来做集合比对。 */
function menuLabels(): string[] {
  return screen.getAllByRole('menuitem').map((node) => node.textContent ?? '');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ContextMenu 条目矩阵', () => {
  it('内置应用只有「打开」一项', () => {
    renderMenu(builtinItem(), 'desktop', desktopHandlers());
    expect(menuLabels()).toEqual(['打开']);
  });

  it('桌面上的用户项给六条：打开 / 从桌面移除 / 重命名 / 编辑链接 / 隐藏 / 永久删除', () => {
    renderMenu(linkItem(), 'desktop', desktopHandlers());
    expect(menuLabels()).toEqual([
      '打开',
      '从桌面移除，仍可在启动菜单找到',
      '重命名',
      '编辑链接',
      '隐藏',
      '永久删除，不可恢复',
    ]);
  });

  it('未接 onEditLink 时不渲染「编辑链接」（当前 DesktopShell 的实际接线）', () => {
    const { onEditLink: _omit, ...handlers } = desktopHandlers();
    renderMenu(linkItem(), 'desktop', handlers);
    expect(menuLabels()).not.toContain('编辑链接');
    expect(menuLabels()).toEqual([
      '打开',
      '从桌面移除，仍可在启动菜单找到',
      '重命名',
      '隐藏',
      '永久删除，不可恢复',
    ]);
  });

  it('内置应用即使传满手柄也只有「打开」', () => {
    renderMenu(builtinItem(), 'menu', desktopHandlers());
    expect(menuLabels()).toEqual(['打开']);
  });

  it('启动菜单里的用户项给「钉到桌面」而不是「从桌面移除」', () => {
    renderMenu(linkItem(), 'menu', desktopHandlers());
    const labels = menuLabels();
    expect(labels).toContain('钉到桌面');
    expect(labels).not.toContain('从桌面移除，仍可在启动菜单找到');
  });

  it('已隐藏项文案翻转为「取消隐藏」', () => {
    renderMenu(linkItem({ hidden: true }), 'desktop', desktopHandlers());
    expect(menuLabels()).toContain('取消隐藏');
    expect(menuLabels()).not.toContain('隐藏');
  });

  it('缺手柄即不渲染对应条目（不出现点了没反应的死项）', () => {
    renderMenu(linkItem(), 'desktop', { onClose: vi.fn(), onOpen: vi.fn() });
    expect(menuLabels()).toEqual(['打开']);
  });

  it('危险项带独立样式类，与普通项可区分', () => {
    renderMenu(linkItem(), 'desktop', desktopHandlers());
    const danger = screen.getByRole('menuitem', { name: '永久删除，不可恢复' });
    const normal = screen.getByRole('menuitem', { name: '打开' });
    expect(danger.className).not.toBe(normal.className);
  });
});

describe('ContextMenu 关闭与焦点', () => {
  it('打开后焦点落在首项', async () => {
    renderMenu(linkItem(), 'desktop', desktopHandlers());
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[0]);
    });
  });

  it('Esc 关闭且吞掉事件，不冒泡到 document', async () => {
    const user = userEvent.setup();
    const handlers = desktopHandlers();
    const documentKeydown = vi.fn();
    document.addEventListener('keydown', documentKeydown);

    renderMenu(linkItem(), 'desktop', handlers);
    await user.keyboard('{Escape}');

    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    // 菜单内的 keydown 已 stopPropagation，document 上的监听收不到这次 Esc。
    expect(documentKeydown).not.toHaveBeenCalled();
    document.removeEventListener('keydown', documentKeydown);
  });

  it('Tab 关闭菜单（不把焦点留在已关闭的浮层里）', async () => {
    const user = userEvent.setup();
    const handlers = desktopHandlers();

    renderMenu(linkItem(), 'desktop', handlers);
    await user.keyboard('{Tab}');

    expect(handlers.onClose).toHaveBeenCalled();
  });

  it('点击菜单外关闭，点击菜单内不关闭', async () => {
    const user = userEvent.setup();
    const handlers = desktopHandlers();

    renderMenu(linkItem(), 'desktop', handlers);
    await user.click(screen.getByRole('menuitem', { name: '打开' }));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);

    handlers.onClose.mockClear();
    await user.click(document.body);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('方向键在条目间环绕，Home / End 跳首尾', async () => {
    const user = userEvent.setup();
    renderMenu(linkItem(), 'desktop', desktopHandlers());
    const items = screen.getAllByRole('menuitem');

    await waitFor(() => expect(document.activeElement).toBe(items[0]));

    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[items.length - 1]);

    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(items[0]);

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(items[items.length - 1]);
  });

  it('点击条目执行对应手柄后关闭', async () => {
    const user = userEvent.setup();
    const handlers = desktopHandlers();
    const item = linkItem();

    renderMenu(item, 'desktop', handlers);
    await user.click(screen.getByRole('menuitem', { name: '重命名' }));

    expect(handlers.onRename).toHaveBeenCalledWith(item);
    expect(handlers.onClose).toHaveBeenCalled();
  });

  it('target 为 null 时不渲染任何节点', () => {
    render(<ContextMenu target={null} {...desktopHandlers()} />);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
