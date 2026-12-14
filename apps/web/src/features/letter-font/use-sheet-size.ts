/**
 * useSheetSize：量出「这张纸能占多大」，生成整数行的信纸规格。
 *
 * ═══ 旧实现为什么会把纸压扁 ═══
 * 旧版只读槽位（.slot）的 clientHeight。槽位是 flex:1，高度 = 视口 − 顶栏 −
 * 页标题 − 工具栏 − 翻页器，而这些装饰全是固定 CSS 像素。浏览器放大后
 * 视口本身变小，装饰却一分不让，槽位被压到 0，纸张退化到兜底常数再被
 * overflow 裁掉——用户看到的「整页挤压成一张变形的纸」正是这个。
 * 实测（桌面化前）：100% 1440×900 → 槽位 684；250% 432×280 → 槽位 0。
 *
 * ═══ 新口径：两个与纸张无关的输入 ═══
 *   1) 滚动容器剩余高度 = 容器可视高 − 槽位相对容器上沿 − 下方预留
 *   2) 槽位宽度（由 grid 轨道给出）
 * 两者都不含纸张尺寸，所以「纸变高 → 槽位变高 → 可用高度变化」的反馈回路
 * 被切断：纸张可以安全地撑高页面并产生滚动条。
 *
 * 基准是「最近的可滚动祖先」而不是视口：锁死视口后 `window.scrollY` 恒为 0，
 * 文档不再滚动，滚动只发生在 `.appViewBody`（`data-scroll-container`）上。
 * 继续用 `documentElement.clientHeight` 会把顶栏那 64px 也算进可用空间，
 * 纸张被高估、底部翻页器被挤出可视区。
 *
 * ═══ 核心公式（两条分支，对齐参考站点）═══
 *   sheetCap = min(BASE_HEIGHT, 槽位宽 × √2)      // 一张标准信笺的高度上限
 *   剩余高度 ≥ MIN_HEIGHT → target = min(剩余高度, 槽位宽 × √2)
 *                            （一屏一页，纸居中，无滚动）
 *   剩余高度 < MIN_HEIGHT → target = clamp(sheetCap, MIN_HEIGHT, MAX_HEIGHT)
 *                            （纸按列宽铺满、字号不变，容器滚动）
 *
 * 为什么空间不够时不按剩余高度：放大到 250% 后剩余高度只剩几十像素，
 * 那不是「纸应该多高」，而是「一屏放不下了」。硬按剩余高度算只会得到
 * 一条被压扁的纸——用户反馈的「整页挤压成变形、文字也变形」正是如此。
 * 参考站点的行为是「纸按列宽铺满、字保持原大小、页面滚动」，这里照此处理。
 *
 * 为什么上限是 BASE_HEIGHT 而不是 MAX_HEIGHT：150% 时纸张列宽有 896，
 * 按 MAX_HEIGHT 会得到 783×1107 的巨幅纸，比一屏高两倍；以「一张标准
 * 信笺」为上限后，放大只是让同一张纸变大、需要滚动，观感与参考站点一致。
 *
 * 为什么空间够时不按宽度：100% 下槽位宽 800，按宽度算纸高会到 1131，
 * 一屏放不下反而要滚动。正常窗口必须保持「一屏一页」。
 *
 * 量不到尺寸时（jsdom、SSR）退化为「视口高度 × 0.7」。
 */
import { useEffect, useRef, useState } from 'react';

import {
  BASE_HEIGHT,
  fitSheet,
  MIN_HEIGHT,
  PAPER_ASPECT,
  type LetterLayout,
  type Sheet,
} from '../../lib/paper-preset';

export interface SheetSize {
  /** 完整信纸规格（含行数、行距、每行字数） */
  sheet: Sheet;
  /** 绑到纸张槽位上的 ref */
  slotRef: React.RefObject<HTMLDivElement>;
}

/** 量不到尺寸时的回落：视口高度的 70%。 */
function fallbackHeight(): number {
  if (typeof window === 'undefined') return 640;
  return Math.max(360, Math.round(window.innerHeight * 0.7));
}

/**
 * 槽位下方需要预留的高度（px）：翻页器 + 间隙 + 页面底部内边距 + 取整余量。
 * 翻页器高度由 sibling.offsetHeight 实测，这里只补固定部分。
 */
const RESERVE_BELOW = 16;

/**
 * 向上查找最近的可滚动祖先。
 *
 * 两级判据，顺序不能反：
 * 1) 先认显式标记 `[data-scroll-container]`——这是应用容器的唯一滚动区
 *    （`AppView` 的 `.appViewBody`），标记优先于样式推断，不受主题样式覆盖影响；
 * 2) 没有再退回计算样式判据：`overflow-y` 为 auto / scroll，且不是 document.body。
 *    body 在锁死视口后 overflow 为 hidden，不是滚动容器，把它当成容器会让
 *    测量基准错位。
 *
 * 都找不到时返回 null，调用方退回视口基准（兼容单测里没有真实布局的 jsdom
 * 环境：那里既没有 `.appViewBody`，`getComputedStyle().overflowY` 也返回空串）。
 */
export function findScrollableAncestor(node: HTMLElement): HTMLElement | null {
  const marked = node.parentElement?.closest<HTMLElement>('[data-scroll-container]');
  if (marked !== null && marked !== undefined) {
    return marked;
  }

  let current: HTMLElement | null = node.parentElement;
  while (current !== null) {
    const overflowY = window.getComputedStyle(current).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && current !== document.body) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/**
 * 测量槽位的可用宽度与可用高度。
 *
 * space 的语义是「槽位在滚动容器内还能长到多高」：
 * 容器可视高 − 槽位相对容器顶部的位置 − 下方兄弟节点占位。
 * 不用 window.scrollY：锁死视口后它恒为 0，且应用内滚动只发生在容器上，
 * 绝对坐标换算会把「容器滚动量」误算进「槽位位置」。
 *
 * 槽位相对容器的偏移用 getBoundingClientRect 相减得到，两者都在视口坐标系，
 * 差值天然抵消了容器自身的滚动量，因此容器滚到哪一处都不影响结果。
 */
function measureSheetSpace(
  node: HTMLElement,
  scrollParent: HTMLElement | null,
): { width: number; space: number } {
  const width = Math.round(node.clientWidth);
  const nodeRect = node.getBoundingClientRect();
  const sibling = node.nextElementSibling as HTMLElement | null;
  const reserve = (sibling?.offsetHeight ?? 0) + RESERVE_BELOW;

  if (scrollParent === null) {
    // 兜底：没有滚动容器时退回视口基准，与改造前行为一致，保证单测与降级路径不回归。
    const viewport = document.documentElement.clientHeight;
    return { width, space: Math.round(viewport - nodeRect.top - reserve) };
  }

  const parentRect = scrollParent.getBoundingClientRect();
  const offsetInParent = nodeRect.top - parentRect.top;
  const space = Math.round(scrollParent.clientHeight - offsetInParent - reserve);
  return { width, space };
}

/**
 * 观察槽位尺寸并生成信纸规格。
 *
 * @param fontSize 正文字号（px），决定行距与每行字数
 */
export function useSheetSize(
  fontSize: number,
  layout: LetterLayout = 'horizontal',
  charAdvance = fontSize,
): SheetSize {
  const slotRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, space: 0 });

  useEffect(() => {
    const node = slotRef.current;
    if (node === null) return;

    // 滚动容器在一次挂载期内不会变（AppView 是稳定父级），但必须在这里解析，
    // 因为 ResizeObserver 要观察它：容器高度变化（缩放、窗口拖拽）时
    // 槽位自身尺寸可能不变，只观察槽位会漏掉这一路。
    const scrollParent = findScrollableAncestor(node);

    const read = (): void => {
      /*
       * 元素不可见（被 [hidden] 藏起、或尚未布局）时，clientWidth/Height 与
       * getBoundingClientRect().top 全是 0，据此算出的「剩余高度」等于整个
       * 视口、宽度等于 0（不设上限），纸张会被算成 738 高 —— 而写作 / 预览
       * 两个视图常驻、用 hidden 切换，隐藏的那个会把错误尺寸经 onSizeChange
       * 传给另一个，表现为「预览纸张比槽位宽 122px、正文溢出框线」。
       * 因此这里直接跳过不可见的测量，保留上一次的有效值。
       */
      if (node.clientWidth === 0 && node.clientHeight === 0) return;
      const measured = measureSheetSpace(node, scrollParent);
      setBox((prev) =>
        prev.width === measured.width && prev.space === measured.space ? prev : measured,
      );
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    if (scrollParent !== null) {
      observer.observe(scrollParent);
    }
    // 窗口尺寸变化时槽位自身尺寸可能不变（它被 min-height 撑着），
    // ResizeObserver 抓不到，必须显式监听。
    window.addEventListener('resize', read);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', read);
    };
  }, []);

  /*
   * 宽度能支持的最大纸高：纸宽 = 纸高 × 1/√2 ⇒ 高度上限 = 宽度 × √2。
   * 槽位宽为 0（极端窄屏）时不作约束。
   */
  const fromWidth = box.width > 0 ? box.width / PAPER_ASPECT : Number.POSITIVE_INFINITY;

  /*
   * 剩余高度够用 → 一屏一页；不够 → 按列宽铺满，交给容器滚动。
   * 空间不够时的上限取「一张标准信笺」（BASE_HEIGHT）：放大只是让同一张纸
   * 变大、需要滚动，而不是变成比一屏还高两倍的巨幅纸。
   */
  const enough = box.space >= MIN_HEIGHT;
  const wanted = enough ? box.space : BASE_HEIGHT;
  const target = Math.min(wanted, fromWidth);
  const available = Number.isFinite(target) && target > 0 ? target : fallbackHeight();

  return { sheet: fitSheet(available, fontSize, layout, charAdvance), slotRef };
}
