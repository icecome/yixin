/**
 * 信件正文字号切换。
 *
 * 三档：小（17px）、中（19px，默认）、大（22px）。
 * 写入 `html[data-letter-size]`，由 tokens.css 覆盖块切换
 * `--font-letter-body` 与 `--font-letter-title`。
 *
 * 只放大「用户写的字」：编辑器正文与标题、信纸、详情页正文与标题。
 * 界面元素（导航、按钮、表单标签）不跟随，避免整页缩放导致布局错位。
 *
 * 与字体切换同一模式：属性驱动 + localStorage 持久化 + 首帧前写入防闪烁。
 */
import { useCallback, useEffect, useState } from 'react';

/** 可选字号标识。 */
export type LetterSize = 'sm' | 'md' | 'lg';

const STORAGE_KEY = 'yixin-letter-size';

/** 字号选项元数据：label 与 tokens.css 的实际值保持一致。 */
export const LETTER_SIZE_OPTIONS: ReadonlyArray<{
  value: LetterSize;
  label: string;
  /** 界面上的样张字号，直观展示档位差异 */
  sampleSize: string;
}> = [
  { value: 'sm', label: '小', sampleSize: '17px' },
  { value: 'md', label: '中', sampleSize: '19px' },
  { value: 'lg', label: '大', sampleSize: '22px' },
];

/** 默认字号：中号。 */
export const DEFAULT_LETTER_SIZE: LetterSize = 'md';

function isLetterSize(value: string | null): value is LetterSize {
  return value === 'sm' || value === 'md' || value === 'lg';
}

/** 读取已存偏好；无记录或非法值时返回 'md'（中号为新基准）。 */
export function readStoredLetterSize(): LetterSize {
  if (typeof window === 'undefined') return 'md';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isLetterSize(raw) ? raw : 'md';
  } catch {
    return 'md';
  }
}

/** 把字号写到 html 属性。 */
function applyLetterSize(size: LetterSize): void {
  document.documentElement.setAttribute('data-letter-size', size);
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
    setState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 隐私模式下写不了 localStorage：本次会话仍生效，只是不持久
    }
  }, []);

  return { letterSize, setLetterSize };
}
