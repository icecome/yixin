/**
 * 信件版式切换：横排 / 竖排。
 *
 * 竖排用 CSS `writing-mode: vertical-rl` 实现：文字自上而下、列自右向左，
 * 中文本身直立，不需要 `text-orientation` 干预。
 *
 * 与字体、字号同一模式：写入 `html[data-letter-layout]`，由 tokens.css 与
 * 各组件的 `:global(html[data-letter-layout='vertical'])` 选择器接管。
 *
 * 只作用于「用户写的字」：编辑器、信纸、详情页正文。界面元素保持横排。
 */
import { useCallback, useEffect, useState } from 'react';

/** 版式标识。 */
export type LetterLayout = 'horizontal' | 'vertical';

const STORAGE_KEY = 'yixin-letter-layout';

/** 版式选项元数据。 */
export const LETTER_LAYOUT_OPTIONS: ReadonlyArray<{
  value: LetterLayout;
  label: string;
  /** 界面示意：用竖排字符直观表达 */
  hint: string;
}> = [
  { value: 'horizontal', label: '横排', hint: '行' },
  { value: 'vertical', label: '竖排', hint: '列' },
];

function isLetterLayout(value: string | null): value is LetterLayout {
  return value === 'horizontal' || value === 'vertical';
}

/** 读取已存偏好；无记录或非法值时返回 'horizontal'。 */
export function readStoredLetterLayout(): LetterLayout {
  if (typeof window === 'undefined') return 'horizontal';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isLetterLayout(raw) ? raw : 'horizontal';
  } catch {
    return 'horizontal';
  }
}

/** 把版式写到 html 属性。 */
function applyLetterLayout(layout: LetterLayout): void {
  document.documentElement.setAttribute('data-letter-layout', layout);
}

/** 版式切换 hook：返回当前值与 setter。 */
export function useLetterLayout(): {
  letterLayout: LetterLayout;
  setLetterLayout: (next: LetterLayout) => void;
} {
  const [letterLayout, setState] = useState<LetterLayout>(() => readStoredLetterLayout());

  useEffect(() => {
    applyLetterLayout(letterLayout);
  }, [letterLayout]);

  const setLetterLayout = useCallback((next: LetterLayout) => {
    setState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 隐私模式下写不了 localStorage：本次会话仍生效，只是不持久
    }
  }, []);

  return { letterLayout, setLetterLayout };
}
