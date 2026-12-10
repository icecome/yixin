/**
 * useCharAdvance：量出「一个汉字沿书写方向的步进」。
 *
 * 横排时这个值恒等于字号（实测 22px → 22px/字）。
 * 竖排时由字体的竖排度量决定，**不等于字号**：
 * 霞鹜文楷屏幕版实测为字号 × 1.31，朱雀仿宋约 × 1.31。
 *
 * 这正是竖排「每隔两列错位半个字」的根因：
 * 原来用字号当步进算每列字数，算出来的列容量比实际能放的多，
 * 于是每列末尾都会多挤进半个字，累积后与界栏错开。
 *
 * 做法：用一个不可见的竖排探针量 10 个字的总高，除以 10 得到真实步进。
 * 字体或字号变化时重测，结果缓存在 state 里。
 */
import { useEffect, useState } from 'react';

import type { LetterLayout } from './use-letter-layout';

/** 量测失败时的回落比例：CJK 字体竖排步进普遍略大于 1em。 */
const FALLBACK_VERTICAL_RATIO = 1.31;

/**
 * 返回一个汉字沿书写方向的步进（px）。
 *
 * @param fontSize 正文字号
 * @param layout 版式；横排直接返回字号
 * @param fontFamily 当前生效的信件字体（CSS font-family 串）
 */
export function useCharAdvance(
  fontSize: number,
  layout: LetterLayout,
  fontFamily: string,
): number {
  const [ratio, setRatio] = useState(FALLBACK_VERTICAL_RATIO);

  useEffect(() => {
    if (layout !== 'vertical') return;
    if (typeof document === 'undefined') return;

    const probe = document.createElement('div');
    probe.textContent = '一二三四五六七八九十';
    probe.style.cssText = [
      'position:absolute',
      'left:-9999px',
      'top:0',
      'visibility:hidden',
      'pointer-events:none',
      'writing-mode:vertical-rl',
      `font-size:${fontSize}px`,
      `font-family:${fontFamily}`,
      'line-height:1',
    ].join(';');
    document.body.appendChild(probe);

    const height = probe.getBoundingClientRect().height;
    probe.remove();

    const measured = height > 0 ? height / 10 / fontSize : 0;
    if (measured > 0.5 && measured < 3) setRatio(measured);
  }, [fontSize, layout, fontFamily]);

  return layout === 'vertical' ? fontSize * ratio : fontSize;
}
