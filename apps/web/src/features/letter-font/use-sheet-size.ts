/**
 * useSheetSize：量出纸张槽位的可用高度，生成「整数行」的信纸规格。
 *
 * ═══ 为什么量高度而不是算常数 ═══
 * 纸张之外还有工具栏、页标题、提示条、页脚，它们的高度随内容与窗口变化。
 * 写死常数必然出现「纸偏矮」或「撑出滚动条」。
 * 槽位（.slot）在 CSS 里 flex:1，高度完全由布局给出，这里只把它读出来。
 *
 * ═══ 为什么宽度不读列宽 ═══
 * 纸张宽度 = 高度 × 1/√2。若再把列宽作为上限回灌，会出现
 * 「列宽变 → 纸宽变 → 列宽再变」的循环依赖，纸会被反复压窄。
 * 宽度上限只取视口推导值（稳定量）。
 *
 * 量不到高度时（jsdom、SSR）退化为「视口高度 × 0.7」。
 */
import { useEffect, useRef, useState } from 'react';

import { fitSheet, type LetterLayout, type Sheet } from '../../lib/paper-preset';

export interface SheetSize {
  /** 完整信纸规格（含行数、行距、每行字数） */
  sheet: Sheet;
  /** 绑到纸张槽位上的 ref */
  slotRef: React.RefObject<HTMLDivElement>;
}

/** 量不到高度时的回落：视口高度的 70%。 */
function fallbackHeight(): number {
  if (typeof window === 'undefined') return 640;
  return Math.max(360, Math.round(window.innerHeight * 0.7));
}

/**
 * 观察槽位高度并生成信纸规格。
 *
 * @param fontSize 正文字号（px），决定行距与每行字数
 */
export function useSheetSize(
  fontSize: number,
  layout: LetterLayout = 'horizontal',
  charAdvance = fontSize,
): SheetSize {
  const slotRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const node = slotRef.current;
    if (node === null) return;

    const read = (): void => {
      const next = Math.round(node.clientHeight);
      if (next <= 0) return;
      setHeight((prev) => (prev === next ? prev : next));
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const available = height > 0 ? height : fallbackHeight();
  return { sheet: fitSheet(available, fontSize, layout, charAdvance), slotRef };
}
