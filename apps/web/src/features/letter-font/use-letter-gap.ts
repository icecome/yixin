/**
 * 字距（字符间距）：用户可调的「字间空隙 / 字号」比例。
 *
 * ═══ 为什么是比例而不是像素 ═══
 * 字距必须随字号一起缩放，否则换个字号观感全变（19px 下合适的 4px，
 * 到 32px 下就显得拥挤）。所以对外暴露的是比例，内核对每个字号现算像素。
 *
 * ═══ 为什么不会重叠 ═══
 * 几何内核（paper-preset.fitSheet）里有两条硬约束，与字距是否可调无关：
 *   1) feasible = floor((跨度 − SAFE_SLACK) / advance)  —— 每行字数上限，
 *      保证 charStep ≥ advance，字与字沿书写轴的步进永远不小于字本身
 *   2) gapRatio 低于 MIN_GAP_RATIO（0.18）时被抬到该值 —— 这是「任何字体
 *      的 ink 都不相接」的物理下界
 * 因此把滑块推到最小也只会「更紧」，不会出现笔画交叠；推到最大则格数变少、
 * 单字占位变宽，一行排不下就换行。
 *
 * ═══ 与字号的关系 ═══
 * 字号决定字多大，字距决定字之间空多少，两者正交：
 * 调字距不改字号，调字号不改字距比例（字距的像素值随字号等比变化）。
 */
import { useCallback, useState } from 'react';

import { DEFAULT_GAP_RATIO, MAX_GAP_RATIO, MIN_GAP_RATIO } from '../../lib/paper-preset';

const STORAGE_KEY = 'yixin-letter-gap';

/** 字距下限（相对字号）= 防重叠物理下界。 */
export const LETTER_GAP_MIN = MIN_GAP_RATIO;

/** 字距上限（相对字号）。 */
export const LETTER_GAP_MAX = MAX_GAP_RATIO;

/** 默认字距：等于下限，即「最紧但仍不重叠」。 */
export const DEFAULT_LETTER_GAP = DEFAULT_GAP_RATIO;

/** 滑块步长：0.01 的比例，肉眼可辨且不会过密。 */
export const LETTER_GAP_STEP = 0.01;

/** 把任意输入钳制到合法区间。 */
export function clampLetterGap(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_LETTER_GAP;
  const rounded = Math.round(value * 100) / 100;
  return Math.min(LETTER_GAP_MAX, Math.max(LETTER_GAP_MIN, rounded));
}

/** 读取已存偏好；无记录或非法值时返回默认字距。 */
export function readStoredLetterGap(): number {
  if (typeof window === 'undefined') return DEFAULT_LETTER_GAP;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_LETTER_GAP;
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? clampLetterGap(parsed) : DEFAULT_LETTER_GAP;
  } catch {
    return DEFAULT_LETTER_GAP;
  }
}

/** 字距切换 hook：返回当前比例与 setter。 */
export function useLetterGap(): {
  letterGap: number;
  setLetterGap: (next: number) => void;
} {
  const [letterGap, setState] = useState<number>(() => readStoredLetterGap());

  const setLetterGap = useCallback((next: number) => {
    const clamped = clampLetterGap(next);
    setState(clamped);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(clamped));
    } catch {
      // 隐私模式下写不了 localStorage：本次会话仍生效，只是不持久
    }
  }, []);

  return { letterGap, setLetterGap };
}

/** 把比例换算成当前字号下的像素值（供界面读数）。 */
export function gapPxOf(letterGap: number, fontSize: number): number {
  return Math.round(fontSize * letterGap);
}
