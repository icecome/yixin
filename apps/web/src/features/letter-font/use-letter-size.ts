/**
 * 信件正文字号（连续可调）。
 *
 * ═══ 为什么从三档改成滑块 ═══
 * 三档（17/19/22）只覆盖 3 个离散值，用户想在「中」和「大」之间微调时
 * 无处可去。改成 14–32px 的连续滑块后，任意整数都能选，观感可精细调节。
 *
 * ═══ 连续字号会不会引入重叠 ═══
 * 不会。字格几何（paper-preset）里所有量都由 fontSize 与实测 advance 派生：
 *   cellSize  = max(round(fontSize × 1.35), advance + max(2, round(fontSize × 0.18)))
 *   perLine   = min(floor(跨度 / cellSize), floor((跨度 − SAFE_SLACK) / advance))
 *   charStep  = (跨度 + advance − SAFE_SLACK) / (perLine + 1)
 * 只要 charStep ≥ advance 且内容总宽 ≤ 跨度 − SAFE_SLACK，就不会重叠；
 * 这两条约束由 perLine 的 feasible 上限与 SAFE_SLACK 恒等式保证，
 * 与 fontSize 是否连续无关。所以滑块落在任何整数上都是安全的。
 * 唯一会变的是「每行字数」——它随字号连续变化，这是应有行为。
 *
 * ═══ 只限制最小 / 最大 ═══
 * LETTER_SIZE_MIN / MAX 是唯一约束，中间不设台阶。
 *
 * 只放大「用户写的字」：编辑器正文与标题、信纸、详情页正文与标题。
 * 界面元素（导航、按钮、表单标签）不跟随，避免整页缩放导致布局错位。
 *
 * 与字体切换同一模式：CSS 变量驱动 + localStorage 持久化 + 首帧前写入防闪烁。
 */
import { useCallback, useEffect, useState } from 'react';

/** 正文字号（px），连续值。 */
export type LetterSize = number;

/** 字号下限（px）：再小就影响可读性。 */
export const LETTER_SIZE_MIN = 14;

/**
 * 字号上限（px）。
 *
 * 取 32 而不是更小：32px 时字格边长 43、基准纸高下每行仍排得下 9 字，
 * 一页 11 行共 99 字，大字号（题词、短笺）可用；再大就会退到 7 字以下，
 * 一页写不满一句话，失去信纸的意义。
 */
export const LETTER_SIZE_MAX = 32;

/** 默认字号（px）。 */
export const DEFAULT_LETTER_SIZE = 19;

/** 滑块步长（px）：1px 连续可调。 */
export const LETTER_SIZE_STEP = 1;

const STORAGE_KEY = 'yixin-letter-size';

/** 把任意输入钳制到合法字号区间并取整。 */
export function clampLetterSize(value: number): LetterSize {
  if (!Number.isFinite(value)) return DEFAULT_LETTER_SIZE;
  return Math.min(LETTER_SIZE_MAX, Math.max(LETTER_SIZE_MIN, Math.round(value)));
}

/** 读取已存偏好；无记录或非法值时返回默认字号。 */
export function readStoredLetterSize(): LetterSize {
  if (typeof window === 'undefined') return DEFAULT_LETTER_SIZE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_LETTER_SIZE;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? clampLetterSize(parsed) : DEFAULT_LETTER_SIZE;
  } catch {
    return DEFAULT_LETTER_SIZE;
  }
}

/**
 * 把字号写到 CSS 变量与 html 属性。
 *
 * 两个都写：
 *   - `--font-letter-body` / `--font-letter-title` 供 LetterEditor、详情页等
 *     仍用变量的地方消费；
 *   - `data-letter-size` 写成数值，便于调试与测试断言。
 */
function applyLetterSize(size: LetterSize): void {
  const root = document.documentElement;
  root.style.setProperty('--font-letter-body', `${size}px`);
  root.style.setProperty('--font-letter-title', `${Math.round(size * 1.6)}px`);
  root.setAttribute('data-letter-size', String(size));
}

/** 字号切换 hook：返回当前值与 setter。 */
export function useLetterSize(): {
  letterSize: LetterSize;
  setLetterSize: (next: LetterSize) => void;
} {
  const [letterSize, setState] = useState<LetterSize>(() => readStoredLetterSize());

  useEffect(() => {
    applyLetterSize(letterSize);
  }, [letterSize]);

  const setLetterSize = useCallback((next: LetterSize) => {
    const clamped = clampLetterSize(next);
    setState(clamped);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(clamped));
    } catch {
      // 隐私模式下写不了 localStorage：本次会话仍生效，只是不持久
    }
  }, []);

  return { letterSize, setLetterSize };
}
