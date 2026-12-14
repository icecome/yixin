/**
 * findScrollableAncestor 单测。
 *
 * 这个函数决定信纸「还能长多高」的测量基准，两级判据的顺序是硬约束：
 *
 * 1. 先认显式标记 `[data-scroll-container]`——`AppView` 的 `.appViewBody`
 *    是应用内唯一滚动区，标记优先于样式推断，不受主题覆盖影响；
 * 2. 没有标记才退回计算样式：`overflow-y` 为 `auto` / `scroll` 且不是
 *    `document.body`。body 在锁死视口后是 `overflow: hidden`，把它当容器
 *    会让测量基准错位；即便它被设成 auto，也必须排除。
 *
 * 顺序反过来（先算样式再找标记）会出现一类很难查的缺陷：某个中间容器
 * 因为主题或浏览器默认值恰好是 `overflow-y: auto`，纸张就会按那个容器
 * 的高度算，表现是「纸张突然矮了一截」，而 DOM 结构与样式都没变。
 *
 * 文件位置说明：函数住在 `features/letter-font/`，测试就近放在同一目录的
 * `__tests__/` 下；放进 `features/desktop/__tests__/` 会让它看起来是桌面模块的
 * 契约，而它服务的是写信页。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { findScrollableAncestor } from '../use-sheet-size';

/** 造一个挂在 document.body 下的节点树，返回最内层节点。 */
function mountTree(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  const deepest = host.querySelector<HTMLElement>('[data-leaf]');
  if (deepest === null) throw new Error('测试树缺少 [data-leaf] 标记');
  return deepest;
}

/** 让指定元素的 `overflow-y` 计算值固定，其余元素保持默认。 */
function stubOverflowY(target: HTMLElement, value: string): void {
  const original = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) => {
    const style = original(element);
    if (element !== target) return style;
    return new Proxy(style, {
      get(base, property, receiver) {
        if (property === 'overflowY') return value;
        return Reflect.get(base, property, receiver) as unknown;
      },
    }) as CSSStyleDeclaration;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('findScrollableAncestor · 第一级：data-scroll-container 标记', () => {
  it('命中带标记的祖先', () => {
    const leaf = mountTree(
      '<div data-scroll-container><div><div data-leaf></div></div></div>',
    );
    const found = findScrollableAncestor(leaf);
    expect(found).not.toBeNull();
    expect(found?.hasAttribute('data-scroll-container')).toBe(true);
  });

  it('标记优先于更近的可滚动样式祖先', () => {
    const leaf = mountTree(
      '<div data-scroll-container><div id="middle"><div data-leaf></div></div></div>',
    );
    const middle = leaf.parentElement;
    if (middle === null) throw new Error('测试树结构不符');
    stubOverflowY(middle, 'auto');

    const found = findScrollableAncestor(leaf);
    expect(found?.hasAttribute('data-scroll-container')).toBe(true);
  });

  it('从节点自身开始的父级查找不把节点本身当容器', () => {
    const leaf = mountTree('<div data-scroll-container><div data-leaf></div></div>');
    leaf.setAttribute('data-scroll-container', '');
    const found = findScrollableAncestor(leaf);
    // 自身带标记也不算：查找范围是 parentElement 起
    expect(found).toBe(leaf.parentElement);
  });
});

describe('findScrollableAncestor · 第二级：overflow-y 计算样式回退', () => {
  it('没有标记时按 overflow-y: auto 命中', () => {
    const leaf = mountTree('<div id="scroller"><div data-leaf></div></div>');
    const scroller = leaf.parentElement;
    if (scroller === null) throw new Error('测试树结构不符');
    stubOverflowY(scroller, 'auto');

    const found = findScrollableAncestor(leaf);
    expect(found).toBe(scroller);
  });

  it('overflow-y: scroll 同样命中', () => {
    const leaf = mountTree('<div id="scroller"><div data-leaf></div></div>');
    const scroller = leaf.parentElement;
    if (scroller === null) throw new Error('测试树结构不符');
    stubOverflowY(scroller, 'scroll');

    expect(findScrollableAncestor(leaf)).toBe(scroller);
  });

  it('overflow-y: visible 不命中，继续向上找', () => {
    const leaf = mountTree('<div id="outer"><div id="inner"><div data-leaf></div></div></div>');
    const inner = leaf.parentElement;
    const outer = inner?.parentElement ?? null;
    if (inner === null || outer === null) throw new Error('测试树结构不符');
    stubOverflowY(outer, 'auto');

    expect(findScrollableAncestor(leaf)).toBe(outer);
  });

  it('document.body 即使 overflow-y 为 auto 也被排除', () => {
    const leaf = mountTree('<div data-leaf></div>');
    stubOverflowY(document.body, 'auto');
    expect(findScrollableAncestor(leaf)).toBeNull();
  });

  it('两级都找不到时返回 null（jsdom 默认环境）', () => {
    const leaf = mountTree('<div><div data-leaf></div></div>');
    expect(findScrollableAncestor(leaf)).toBeNull();
  });
});
