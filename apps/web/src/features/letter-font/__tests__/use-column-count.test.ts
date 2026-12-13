/** useColumnCount：存储读写、html 属性下发、非法值回落。 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  COLUMN_COUNT_OPTIONS,
  DEFAULT_COLUMN_COUNT,
  readStoredColumnCount,
  useColumnCount,
} from '../use-column-count';

const KEY = 'yixin-column-count';

describe('useColumnCount', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-column-count');
  });

  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-column-count');
  });

  it('选项元数据：8 列疏朗 / 10 列细密', () => {
    expect(COLUMN_COUNT_OPTIONS.map((option) => option.value)).toEqual([8, 10]);
    expect(COLUMN_COUNT_OPTIONS.map((option) => option.hint)).toEqual(['疏朗', '细密']);
    expect(DEFAULT_COLUMN_COUNT).toBe(8);
  });

  it('首帧读存储并写 html[data-column-count]', () => {
    window.localStorage.setItem(KEY, '10');
    const { result } = renderHook(() => useColumnCount());
    expect(result.current.columnCount).toBe(10);
    expect(document.documentElement.getAttribute('data-column-count')).toBe('10');
  });

  it('无存储或非法值回落 8', () => {
    expect(readStoredColumnCount()).toBe(8);
    window.localStorage.setItem(KEY, '12');
    expect(readStoredColumnCount()).toBe(8);
    const { result } = renderHook(() => useColumnCount());
    expect(result.current.columnCount).toBe(8);
  });

  it('setter 同时更新状态、存储与 html 属性', () => {
    const { result } = renderHook(() => useColumnCount());
    act(() => {
      result.current.setColumnCount(10);
    });
    expect(result.current.columnCount).toBe(10);
    expect(window.localStorage.getItem(KEY)).toBe('10');
    expect(document.documentElement.getAttribute('data-column-count')).toBe('10');
    act(() => {
      result.current.setColumnCount(8);
    });
    expect(result.current.columnCount).toBe(8);
  });
});
