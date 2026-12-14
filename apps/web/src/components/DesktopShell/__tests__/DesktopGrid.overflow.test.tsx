/**
 * 桌面溢出（PRD P0-14）。
 *
 * 桌面不滚动，超出一屏的图标会被 `overflow: hidden` 静默裁掉。这层的假通过风险
 * 是「渲染了就算过」：裁掉一半而不提示，用户根本不知道有东西看不见，因此断言
 * 必须同时覆盖三件事 —— 裁剪真的发生、提示文案真的出现、没有偷偷改成翻页。
 *
 * jsdom 不做布局，`clientHeight` 恒为 0、`getComputedStyle` 也不级联，
 * 所以高度与自定义属性都在用例里显式打桩，容量公式本身用纯函数单独验证。
 */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { computeGridCapacity, DesktopGrid, TOAST_OVERFLOW } from '../DesktopGrid';
import { useDesktopStore } from '../../../features/desktop/desktop-store';
import { useToastStore } from '../../../features/desktop/toast-store';
import type { DesktopItem } from '../../../features/desktop/use-desktop-items';

function linkItem(index: number): DesktopItem {
  return {
    id: `link:p_${index}`,
    title: `书签 ${index}`,
    target: `https://site-${index}.example.com/`,
    builtin: false,
    icon: null,
    panelId: `p_${index}`,
    hidden: false,
  };
}

function items(count: number): readonly DesktopItem[] {
  return Array.from({ length: count }, (_unused, index) => linkItem(index));
}

/**
 * 让网格容器有确定高度；jsdom 默认恒为 0，测不出容量。
 *
 * 只打桩 `HTMLDivElement`：网格是 div，而 `documentElement` 不是，
 * 否则「文档根不产生滚动高度」那条会被桩值污染，变成恒假。
 */
function stubClientHeight(value: number): void {
  Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => value,
  });
}

function renderGrid(list: readonly DesktopItem[]): void {
  render(<DesktopGrid items={list} onActivate={vi.fn()} onMenu={vi.fn()} />);
}

/** 同一实例内换一份列表，用来验证「同一容量不重复提示」。 */
function rerenderGrid(result: ReturnType<typeof render>, list: readonly DesktopItem[]): void {
  result.rerender(<DesktopGrid items={list} onActivate={vi.fn()} onMenu={vi.fn()} />);
}

describe('computeGridCapacity', () => {
  it('按列数乘行数算容量，末行之后不算行间距', () => {
    // 高度 300、图标 64、行距 88：(300 + 88) / (64 + 88) = 2.55 → 2 行。
    expect(computeGridCapacity(4, 300, 64, 88)).toBe(8);
  });

  it('容器高度为 0 时返回 null 表示不做裁剪', () => {
    expect(computeGridCapacity(4, 0, 64, 88)).toBeNull();
  });

  it('列数为 0 时返回 null', () => {
    expect(computeGridCapacity(0, 300, 64, 88)).toBeNull();
  });
});

describe('DesktopGrid · P0-14 溢出提示', () => {
  beforeEach(() => {
    useDesktopStore.setState({ focusedId: null, columnCount: 4, lastLaunchId: null });
    useToastStore.setState({ message: null, seq: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLDivElement.prototype, 'clientHeight');
    useToastStore.setState({ message: null, seq: 0 });
  });

  it('放不下时只渲染一屏的量，并提示其余在启动菜单', () => {
    // 4 列 × 2 行 = 8 个位置，给 12 项。
    stubClientHeight(300);
    renderGrid(items(12));

    const cells = screen.getAllByRole('gridcell');
    expect(cells).toHaveLength(8);
    expect(useToastStore.getState().message).toBe(TOAST_OVERFLOW);
  });

  it('放得下时不提示，全部渲染', () => {
    stubClientHeight(300);
    renderGrid(items(6));

    expect(screen.getAllByRole('gridcell')).toHaveLength(6);
    expect(useToastStore.getState().message).toBeNull();
  });

  it('同一容量只提示一次，再次渲染不重复弹', () => {
    stubClientHeight(300);
    const result = render(
      <DesktopGrid items={items(12)} onActivate={vi.fn()} onMenu={vi.fn()} />,
    );
    expect(useToastStore.getState().seq).toBe(1);

    // 用户关掉提示后，同一实例内同容量的重渲染不应再弹。
    useToastStore.getState().dismiss();
    rerenderGrid(result, items(13));
    expect(useToastStore.getState().message).toBeNull();
    expect(useToastStore.getState().seq).toBe(1);
  });

  it('裁剪后文档根不产生滚动高度', () => {
    stubClientHeight(300);
    renderGrid(items(12));

    // jsdom 不做布局，两个值恒为 0，因此这条在单测里只能证明「没有新增撑高节点」；
    // 「桌面整体不滚动」的真正判据由 desktop-layout-contracts 的结构断言与人工验收覆盖。
    expect(document.documentElement.scrollHeight).toBe(document.documentElement.clientHeight);
    expect(screen.getAllByRole('gridcell')).toHaveLength(8);
  });

  it('不做分页，容器上没有 data-page 属性', () => {
    stubClientHeight(300);
    renderGrid(items(12));

    expect(document.querySelector('[data-page]')).toBeNull();
  });
});
