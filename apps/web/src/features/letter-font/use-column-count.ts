/**
 * 竖排列数切换：8 列疏朗 / 10 列细密。
 *
 * 与字体、字号、版式同一模式：写入 `html[data-column-count]` 供统一读取，
 * 但列数并不靠 CSS 选择器生效：真正的几何由 useColumnCount 的返回值经
 * ComposePage 传给 LetterComposer / LetterPaper 的 columnCount prop，
 * 最终由 fitSheet 的 cols 参数消费。只有竖排会用到；横排忽略该值。
 */
import { useCallback, useEffect, useState } from 'react';

/** 列数标识。 */
export type ColumnCount = 8 | 10;

const STORAGE_KEY = 'yixin-column-count';

/** 默认列数。 */
export const DEFAULT_COLUMN_COUNT: ColumnCount = 8;

/** 列数选项元数据。 */
export const COLUMN_COUNT_OPTIONS: ReadonlyArray<{
  value: ColumnCount;
  label: string;
  hint: string;
}> = [
  { value: 8, label: '8 列', hint: '疏朗' },
  { value: 10, label: '10 列', hint: '细密' },
];

/** 读取已存偏好；无记录或非法值时返回 8。 */
export function readStoredColumnCount(): ColumnCount {
  if (typeof window === 'undefined') return DEFAULT_COLUMN_COUNT;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === '10' ? 10 : DEFAULT_COLUMN_COUNT;
  } catch {
    return DEFAULT_COLUMN_COUNT;
  }
}

/** 把列数写到 html 属性。 */
function applyColumnCount(count: ColumnCount): void {
  document.documentElement.setAttribute('data-column-count', String(count));
}

/** 列数切换 hook：返回当前值与 setter。 */
export function useColumnCount(): {
  columnCount: ColumnCount;
  setColumnCount: (next: ColumnCount) => void;
} {
  const [columnCount, setState] = useState<ColumnCount>(() => readStoredColumnCount());

  useEffect(() => {
    applyColumnCount(columnCount);
  }, [columnCount]);

  const setColumnCount = useCallback((next: ColumnCount) => {
    const value: ColumnCount = next === 10 ? 10 : DEFAULT_COLUMN_COUNT;
    setState(value);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      // 隐私模式下写不了 localStorage：本次会话仍生效，只是不持久
    }
  }, []);

  return { columnCount, setColumnCount };
}
