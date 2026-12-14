/**
 * useGridColumns 单测。
 *
 * 这个 hook 只做一件事：把 CSS Grid 在布局阶段算出的列数抄一份给 store，
 * 供方向键「上下移动一整行」换算行偏移。因此测试冻结的是**读取口径**：
 * - `gridTemplateColumns` 是空格分隔的轨道列表，元素个数即列数；
 * - 值为空串或 `none`（容器宽为 0、未挂载、被隐藏）时不写入，
 *   保留上一次的有效值——写 0 会让方向键的下移算成「原地不动」。
 *
 * jsdom 不做布局，`getComputedStyle` 对 `gridTemplateColumns` 恒返回空串，
 * 所以这里直接替换 `window.getComputedStyle`，让被测代码读到受控的轨道值。
 * 这是对「浏览器算出什么」的模拟，不是对实现细节的断言：无论 hook 换成
 * 读 `gridTemplateColumns` 还是别的属性，只要列数正确本用例就该通过。
 */
import { screen } from '@testing-library/react';
import { useRef, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDesktopStore } from '../desktop-store';
import { useGridColumns } from '../use-grid-columns';
import { renderWithDesktopShell } from '../../../test-utils/render-with-providers';

/** 让 `getComputedStyle` 返回指定的轨道列表，其余属性仍走原实现。 */
function stubGridColumns(tracks: string): void {
  const original = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) => {
    const style = original(element);
    return new Proxy(style, {
      get(target, property, receiver) {
        if (property === 'gridTemplateColumns') return tracks;
        return Reflect.get(target, property, receiver) as unknown;
      },
    }) as CSSStyleDeclaration;
  });
}

/** 把 ref 挂到真实节点上，hook 才能读到计算样式。 */
function GridProbe(): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useGridColumns(ref);
  return <div ref={ref} data-testid="grid" />;
}

describe('useGridColumns', () => {
  beforeEach(() => {
    useDesktopStore.getState().setColumnCount(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('从计算样式读出列数并写入 store', () => {
    stubGridColumns('64px 64px 64px');
    renderWithDesktopShell(<GridProbe />);
    expect(screen.getByTestId('grid')).toBeTruthy();
    expect(useDesktopStore.getState().columnCount).toBe(3);
  });

  it('单列也正确', () => {
    stubGridColumns('120px');
    renderWithDesktopShell(<GridProbe />);
    expect(useDesktopStore.getState().columnCount).toBe(1);
  });

  it('多轨道含不同宽度时按轨道个数计数', () => {
    stubGridColumns('96px 104px 96px 104px 96px');
    renderWithDesktopShell(<GridProbe />);
    expect(useDesktopStore.getState().columnCount).toBe(5);
  });

  it('值为 none 时保留上一次的有效列数', () => {
    useDesktopStore.getState().setColumnCount(4);
    stubGridColumns('none');
    renderWithDesktopShell(<GridProbe />);
    expect(useDesktopStore.getState().columnCount).toBe(4);
  });

  it('值为空串时保留上一次的有效列数', () => {
    useDesktopStore.getState().setColumnCount(2);
    stubGridColumns('');
    renderWithDesktopShell(<GridProbe />);
    expect(useDesktopStore.getState().columnCount).toBe(2);
  });

  it('连续多条空格不会被算成额外轨道', () => {
    stubGridColumns('64px  64px');
    renderWithDesktopShell(<GridProbe />);
    expect(useDesktopStore.getState().columnCount).toBe(2);
  });
});
