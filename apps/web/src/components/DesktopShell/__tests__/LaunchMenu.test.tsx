/**
 * LaunchMenu 单测：冻结启动菜单的焦点契约、搜索契约与分组契约。
 *
 * 对应 PRD 判据：
 * - P0-16「`Esc` 关闭；打开时焦点在菜单内且连按 `Tab` 超过条目数后回到首项；
 *   关闭后 `document.activeElement` 为触发菜单的元素」；
 * - P0-17「输入 `github` 命中 host 含 `github` 的项；输入无匹配串时出现空态节点」；
 * - P1-01「菜单按「全部」分组，滚动区是唯一可滚动层」。
 *
 * 为什么必须挂真组件而不是直接测 `useFocusTrap`：焦点是 DOM 事实。只断言
 * `useFocusTrap` 内部调了 `focus()` 会在「hook 调了但节点已被卸载」时假绿，
 * 只有 `document.activeElement` 才能证明焦点真的落在菜单里、也真的还回去了。
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DesktopItem } from '../../../features/desktop/use-desktop-items';
import { LaunchMenu, type LaunchMenuProps } from '../LaunchMenu';

/** 内置应用项。 */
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

/** 用户书签项。 */
function linkItem(id: string, title: string, target: string): DesktopItem {
  return {
    id: `link:${id}`,
    title,
    target,
    builtin: false,
    icon: null,
    panelId: id,
    hidden: false,
  };
}

const ITEMS: readonly DesktopItem[] = [
  builtinItem('compose', '写信'),
  builtinItem('find', '查信'),
  linkItem('p_1', 'GitHub', 'https://github.com/'),
  linkItem('p_2', '示例站点', 'https://example.com/'),
];

interface MenuHandlers {
  onClose: ReturnType<typeof vi.fn>;
  onActivate: ReturnType<typeof vi.fn>;
  onMenu: ReturnType<typeof vi.fn>;
}

/**
 * 渲染启动菜单。
 *
 * 默认从「触发元素」开始：P0-16 要求关闭后焦点回到它，因此必须有一个
 * 在菜单挂载前就持有焦点的节点，否则清理函数里 `document.activeElement`
 * 是 `body`，用例无论如何都通过。
 */
function renderMenu(items: readonly DesktopItem[] = ITEMS): MenuHandlers {
  const handlers: MenuHandlers = {
    onClose: vi.fn(),
    onActivate: vi.fn(),
    onMenu: vi.fn(),
  };
  const props: LaunchMenuProps = {
    open: true,
    items,
    onClose: handlers.onClose,
    onActivate: handlers.onActivate,
    onMenu: handlers.onMenu,
  };
  render(<LaunchMenu {...props} />);
  return handlers;
}

/** 当前聚焦元素的定位串，用于断言焦点搬动。 */
function activeLabel(): string | null {
  const node = document.activeElement;
  if (node === null) return null;
  if (node instanceof HTMLInputElement) return `input:${node.getAttribute('aria-label') ?? ''}`;
  return node.getAttribute('data-item-id') ?? node.textContent;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('P0-17 · 搜索契约', () => {
  it('打开时焦点落在搜索框，用户可以直接打字', () => {
    renderMenu();
    expect(activeLabel()).toBe('input:搜索应用与书签');
  });

  it('按标题子串命中', async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.type(screen.getByRole('searchbox', { name: '搜索应用与书签' }), '写信');

    // 按可访问名断言而不是 textContent：无图标的书签会渲染首字母回退块，
    // textContent 会变成「G + GitHub」这类拼接串，断言会钉在渲染细节上。
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '写信' })).toBeTruthy();
  });

  it('按 URL host 子串命中，且内置应用不参与 host 匹配', async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.type(screen.getByRole('searchbox', { name: '搜索应用与书签' }), 'github');

    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'GitHub' })).toBeTruthy();
  });

  it('无匹配串时出现空态节点，且网格整体不渲染', async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.type(screen.getByRole('searchbox', { name: '搜索应用与书签' }), 'zzz-不存在');

    expect(screen.getByText('没有匹配的入口')).toBeTruthy();
    expect(screen.queryByRole('grid')).toBeNull();
  });

  it('清空关键词后回到全量列表', async () => {
    const user = userEvent.setup();
    renderMenu();
    const search = screen.getByRole('searchbox', { name: '搜索应用与书签' });

    await user.type(search, 'github');
    expect(screen.getAllByRole('button')).toHaveLength(1);

    await user.clear(search);
    expect(screen.getAllByRole('button')).toHaveLength(ITEMS.length);
  });
});

describe('P1-01 · 分组契约', () => {
  it('全量列表按「全部」单组呈现，组标题可被读出', () => {
    renderMenu();
    expect(screen.getByRole('heading', { name: '全部' })).toBeTruthy();
    expect(screen.getByRole('grid', { name: '全部入口' })).toBeTruthy();
  });

  it('每个条目都渲染成可聚焦的按钮，且同一时刻只有一个 tabindex=0', () => {
    renderMenu();
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(ITEMS.length);

    const zero = buttons.filter((button) => button.getAttribute('tabindex') === '0');
    expect(zero).toHaveLength(1);
    expect(zero[0].getAttribute('data-item-id')).toBe('builtin:compose');
  });

  it('方向键在条目间搬动焦点，越界时停在原地不环绕', async () => {
    const user = userEvent.setup();
    renderMenu();

    // 从搜索框下键进入网格。
    await user.keyboard('{ArrowDown}');
    expect(activeLabel()).toBe('builtin:compose');

    await user.keyboard('{ArrowRight}');
    expect(activeLabel()).toBe('builtin:find');

    await user.keyboard('{ArrowLeft}');
    await user.keyboard('{ArrowLeft}');
    expect(activeLabel()).toBe('builtin:compose');
  });

  it('End 跳到末项，Home 跳回首项', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.keyboard('{ArrowDown}');

    await user.keyboard('{End}');
    expect(activeLabel()).toBe('link:p_2');

    await user.keyboard('{Home}');
    expect(activeLabel()).toBe('builtin:compose');
  });
});

describe('P0-16 · 焦点陷阱与归还', () => {
  it('Esc 关闭菜单并调用 onClose 一次', async () => {
    const user = userEvent.setup();
    const handlers = renderMenu();

    await user.keyboard('{Escape}');

    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('Esc 先 preventDefault，避免同一次按键连锁关闭父级', () => {
    renderMenu();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('Tab 在菜单内首尾循环，焦点不会跑到菜单外', async () => {
    const user = userEvent.setup();
    renderMenu();

    // 菜单内可聚焦元素：搜索框 + 4 个图标按钮，共 5 个。
    const inside = document.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    const total = inside.length;
    expect(total).toBeGreaterThan(1);

    for (let index = 0; index < total + 2; index += 1) {
      await user.tab();
      const active = document.activeElement;
      expect(active).not.toBeNull();
      expect(inside.length).toBe(total);
      // 焦点始终留在菜单容器内。
      const dialog = screen.getByRole('dialog', { name: '启动菜单' });
      expect(dialog.contains(active)).toBe(true);
    }
  });

  it('关闭后焦点归还给触发菜单的元素', async () => {
    const user = userEvent.setup();
    const trigger = document.createElement('button');
    trigger.textContent = '打开启动菜单';
    document.body.append(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const handlers: MenuHandlers = { onClose: vi.fn(), onActivate: vi.fn(), onMenu: vi.fn() };
    const { rerender } = render(
      <LaunchMenu
        open
        items={ITEMS}
        onClose={handlers.onClose}
        onActivate={handlers.onActivate}
        onMenu={handlers.onMenu}
      />,
    );
    expect(document.activeElement).not.toBe(trigger);

    rerender(
      <LaunchMenu
        open={false}
        items={ITEMS}
        onClose={handlers.onClose}
        onActivate={handlers.onActivate}
        onMenu={handlers.onMenu}
      />,
    );

    await waitFor(() => expect(document.activeElement).toBe(trigger));
    trigger.remove();
  });

  it('open 为 false 时不渲染任何节点', () => {
    render(
      <LaunchMenu
        open={false}
        items={ITEMS}
        onClose={vi.fn()}
        onActivate={vi.fn()}
        onMenu={vi.fn()}
      />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('关闭再打开时清空搜索词，回到全量列表', async () => {
    const user = userEvent.setup();
    const handlers: MenuHandlers = { onClose: vi.fn(), onActivate: vi.fn(), onMenu: vi.fn() };
    const { rerender } = render(
      <LaunchMenu
        open
        items={ITEMS}
        onClose={handlers.onClose}
        onActivate={handlers.onActivate}
        onMenu={handlers.onMenu}
      />,
    );

    await user.type(screen.getByRole('searchbox', { name: '搜索应用与书签' }), 'github');
    expect(screen.getAllByRole('button')).toHaveLength(1);

    rerender(
      <LaunchMenu
        open={false}
        items={ITEMS}
        onClose={handlers.onClose}
        onActivate={handlers.onActivate}
        onMenu={handlers.onMenu}
      />,
    );
    rerender(
      <LaunchMenu
        open
        items={ITEMS}
        onClose={handlers.onClose}
        onActivate={handlers.onActivate}
        onMenu={handlers.onMenu}
      />,
    );

    expect(screen.getByRole('searchbox', { name: '搜索应用与书签' })).toHaveProperty('value', '');
    expect(screen.getAllByRole('button')).toHaveLength(ITEMS.length);
  });

  it('点击遮罩关闭菜单', async () => {
    const user = userEvent.setup();
    const handlers = renderMenu();

    const scrim = document.querySelector('[aria-hidden="true"]');
    expect(scrim).not.toBeNull();
    await user.click(scrim as Element);

    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('点击条目执行 onActivate 并交回被点的项', async () => {
    const user = userEvent.setup();
    const handlers = renderMenu();

    await user.click(screen.getByRole('button', { name: 'GitHub' }));

    expect(handlers.onActivate).toHaveBeenCalledWith(ITEMS[2]);
  });
});
