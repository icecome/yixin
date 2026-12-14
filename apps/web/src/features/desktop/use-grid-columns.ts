/**
 * 从计算样式读出当前列数，写入 store 供键盘导航使用。
 *
 * 只读不写布局：列数由 CSS Grid 的 `repeat(auto-fill, ...)` 在布局阶段算出，
 * 这里只是把结果抄一份给「方向键上下移动一整行」用。任何在这里改列数的写法
 * 都会把布局决策搬回 JS，导致首帧闪烁与 jsdom 下的 mock 负担。
 */
import { useEffect } from 'react';

import { useDesktopStore } from './desktop-store';

/**
 * 观察网格容器的列数。
 *
 * @param ref 网格容器的 ref。
 */
export function useGridColumns(ref: React.RefObject<HTMLElement>): void {
  const setColumnCount = useDesktopStore((state) => state.setColumnCount);

  useEffect(() => {
    const node = ref.current;
    if (node === null) return;

    const read = (): void => {
      // computed value 是「64px 64px 64px」这样的空格分隔列表，元素个数即列数。
      // 容器宽为 0（未挂载 / 隐藏）时值为 "none"，此时不写入，保留上一次的有效值。
      const columns = window.getComputedStyle(node).gridTemplateColumns;
      if (columns === '' || columns === 'none') return;
      const count = columns.split(' ').filter((part) => part.length > 0).length;
      setColumnCount(count);
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [ref, setColumnCount]);
}
