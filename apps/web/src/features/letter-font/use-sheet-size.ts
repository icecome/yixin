/**
 * useSheetSize：量出「这张纸能占多大」，生成整数行的信纸规格。
 *
 * ═══ 旧实现为什么会把纸压扁 ═══
 * 旧版只读槽位（.slot）的 clientHeight。槽位是 flex:1，高度 = 视口 − 顶栏 −
 * 页标题 − 工具栏 − 翻页器，而这些装饰全是固定 CSS 像素。浏览器放大后
 * 视口本身变小，装饰却一分不让，槽位被压到 0，纸张退化到兜底常数再被
 * overflow 裁掉——用户看到的「整页挤压成一张变形的纸」正是这个。实测：
 *   100% 1440×900 → 槽位 684 → 纸 484×684、每行 15 字
 *   150%  960×600 → 槽位 142 → 纸被压到下限
 *   250%  432×280 → 槽位   0 → 纸比视口还高，被裁出屏幕
 *
 * ═══ 新口径：两个与纸张无关的输入 ═══
 *   1) 视口剩余高度 = 视口高 − 槽位绝对上沿 − 下方预留（翻页器 + 间隙）
 *   2) 槽位宽度（由 grid 轨道给出）
 * 两者都不含纸张尺寸，所以「纸变高 → 槽位变高 → 可用高度变化」的反馈回路
 * 被切断：纸张可以安全地撑高页面并产生滚动条。
 *
 * ═══ 核心公式（两条分支，对齐参考站点）═══
 *   sheetCap = min(BASE_HEIGHT, 槽位宽 × √2)      // 一张标准信笺的高度上限
 *   剩余高度 ≥ MIN_HEIGHT → target = min(剩余高度, 槽位宽 × √2)
 *                            （一屏一页，纸居中，无滚动）
 *   剩余高度 < MIN_HEIGHT → target = clamp(sheetCap, MIN_HEIGHT, MAX_HEIGHT)
 *                            （纸按列宽铺满、字号不变，页面滚动）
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
      const rect = node.getBoundingClientRect();
      const width = Math.round(node.clientWidth);
      // 文档绝对上沿：页面滚动时不变，避免「滚一下纸就变小」
      const absTop = Math.round(rect.top + window.scrollY);
      const viewport = document.documentElement.clientHeight;
      // 下方预留：翻页器与它和槽位之间的间隙，都与纸张尺寸无关
      const sibling = node.nextElementSibling as HTMLElement | null;
      const reserve = (sibling?.offsetHeight ?? 0) + RESERVE_BELOW;
      const space = Math.round(viewport - absTop - reserve);
      setBox((prev) => (prev.width === width && prev.space === space ? prev : { width, space }));
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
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
   * 剩余高度够用 → 一屏一页；不够 → 按列宽铺满，交给页面滚动。
   * 空间不够时的上限取「一张标准信笺」（BASE_HEIGHT）：放大只是让同一张纸
   * 变大、需要滚动，而不是变成比一屏还高两倍的巨幅纸。
   */
  const enough = box.space >= MIN_HEIGHT;
  const wanted = enough ? box.space : BASE_HEIGHT;
  const target = Math.min(wanted, fromWidth);
  const available = Number.isFinite(target) && target > 0 ? target : fallbackHeight();

  return { sheet: fitSheet(available, fontSize, layout, charAdvance), slotRef };
}
