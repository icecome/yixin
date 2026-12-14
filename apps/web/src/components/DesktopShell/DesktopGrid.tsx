/**
 * 桌面图标网格。
 *
 * 语义用 `role="grid"` + `role="row"` + `role="gridcell"`（`docs/05-desktop/04-交互规范.md` §5.1）：
 * 桌面是二维网格，不是菜单。菜单语义要求 `role="menuitem"` 且方向键仅上下，
 * 与「左右换列、上下换行」的行为不符。
 *
 * 列数不由 JS 决定，只在挂载后从计算样式抄一份给方向键换算行偏移，
 * 见 `use-grid-columns.ts`。
 *
 * 页内重排先落在本地顺序上：服务端排序要等 T08 的 `POST /panel/items/reorder`，
 * 这里只保证拖拽手势本身产生可见结果，顺序变更通过 `onReorder` 交给调用方。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useDesktopStore } from '../../features/desktop/desktop-store';
import { useToastStore } from '../../features/desktop/toast-store';
import { useGridColumns } from '../../features/desktop/use-grid-columns';
import type { DesktopItem } from '../../features/desktop/use-desktop-items';
import { DesktopIcon } from './DesktopIcon';
import styles from './DesktopGrid.module.css';

/** 溢出提示文案（PRD P0-14），逐字固定。 */
export const TOAST_OVERFLOW = '桌面放不下全部图标，其余可在启动菜单找到';

/** 图标尺寸与行间距的兜底值，与 CSS 里 `--desktop-icon-size` / `row-gap` 的缺省一致。 */
const FALLBACK_ICON_SIZE = 64;
const FALLBACK_ROW_GAP = 88;

/** 从 CSS 长度串里取数值；非 px 值（含 `normal`、空串）一律回退。 */
function px(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * 一屏能放下的图标数。
 *
 * 行数按 `floor((高度 + 行间距) / (图标高 + 行间距))`：网格的行高由图标自身撑开，
 * 行间距只在行与行之间出现，末行之后没有，所以补一个行间距再整除。
 * 高度未知（未挂载、容器被隐藏、jsdom 下恒为 0）时返回 null 表示不做裁剪。
 */
export function computeGridCapacity(
  columnCount: number,
  clientHeight: number,
  iconSize: number,
  rowGap: number,
): number | null {
  if (clientHeight <= 0 || columnCount <= 0) return null;
  const rows = Math.floor((clientHeight + rowGap) / (iconSize + rowGap));
  if (rows <= 0) return null;
  return columnCount * rows;
}

export interface DesktopGridProps {
  items: readonly DesktopItem[];
  onActivate: (item: DesktopItem) => void;
  onMenu: (item: DesktopItem, point: { x: number; y: number }) => void;
  /** 拖拽结束后回调新的 id 顺序；不传则重排只在本组件内生效。 */
  onReorder?: (orderedIds: readonly string[]) => void;
  /** 正在行内编辑的项 id；null 表示没有。 */
  editingId?: string | null;
  /** 编辑对象是标题还是链接，决定输入框的初始值与可访问名。 */
  editingField?: 'title' | 'target';
  /** F2 或右键「重命名」进入行内编辑。内置应用不提供该动作，因此按 F2 无响应。 */
  onStartRename?: (item: DesktopItem) => void;
  onRenameCommit?: (item: DesktopItem, title: string) => void;
  onRenameCancel?: () => void;
}

/**
 * 图标网格。
 *
 * roving tabindex：只有当前焦点项 `tabIndex=0`，其余 `-1`。
 * 焦点 id 落在 store 里而不是组件 state：返回桌面时由 `lastLaunchId`
 * 决定归位目标，跨组件读写，组件内 state 传不出去。
 */
export function DesktopGrid({
  items,
  onActivate,
  onMenu,
  onReorder,
  editingId = null,
  editingField = 'title',
  onStartRename,
  onRenameCommit,
  onRenameCancel,
}: DesktopGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(new Map<string, HTMLButtonElement>());

  const focusedId = useDesktopStore((state) => state.focusedId);
  const setFocused = useDesktopStore((state) => state.setFocused);
  const columnCount = useDesktopStore((state) => state.columnCount);

  useGridColumns(gridRef);

  /**
   * 本地顺序。
   *
   * 初始化为入参顺序；`items` 变化（书签增删、登录态切换）时整份重置，
   * 避免把上一次拖拽的残留顺序套到新列表上。
   */
  const [order, setOrder] = useState<readonly string[]>(() => items.map((item) => item.id));
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);
  const orderRef = useRef<readonly string[]>(order);

  useEffect(() => {
    const next = items.map((item) => item.id);
    setOrder(next);
    orderRef.current = next;
  }, [items]);

  /** 按本地顺序重排，`items` 里已不存在的 id 直接丢弃。 */
  const ordered = useMemo<readonly DesktopItem[]>(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const list: DesktopItem[] = [];
    for (const id of order) {
      const found = byId.get(id);
      if (found !== undefined) list.push(found);
    }
    for (const item of items) {
      if (!order.includes(item.id)) list.push(item);
    }
    return list;
  }, [items, order]);

  /**
   * 一屏容量。
   *
   * 桌面不滚动（`.grid` 是 `overflow: hidden`），超出的项会被静默裁掉，
   * 因此必须知道「能放几个」才能主动告知用户其余项在启动菜单里。
   * 高度取容器 `clientHeight`，行距取计算样式：`--desktop-icon-gap-y` 只是
   * 声明值，实际生效值可能被媒体查询改写，读计算样式才与布局一致。
   */
  const [capacity, setCapacity] = useState<number | null>(null);

  useEffect(() => {
    const node = gridRef.current;
    if (node === null) return;

    const read = (): void => {
      const style = window.getComputedStyle(node);
      const iconSize = px(style.getPropertyValue('--desktop-icon-size'), FALLBACK_ICON_SIZE);
      const rowGap = px(style.rowGap, FALLBACK_ROW_GAP);
      setCapacity(computeGridCapacity(columnCount, node.clientHeight, iconSize, rowGap));
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [columnCount]);

  /** 裁剪后实际渲染的项；容量未知（未完成首帧测量）时不裁。 */
  const visible = useMemo<readonly DesktopItem[]>(
    () => (capacity === null ? ordered : ordered.slice(0, capacity)),
    [ordered, capacity],
  );

  /**
   * 溢出提示。
   *
   * 只在「放不下」这件事第一次被观察到时提示一次，用已提示过的容量值做判据：
   * 每次 resize 都弹会盖住用户正在做的事；换了容量（窗口拉大又缩小）说明
   * 场景变了，允许再提示一次。
   */
  const notifiedCapacityRef = useRef<number | null>(null);
  useEffect(() => {
    if (capacity === null) return;
    if (ordered.length <= capacity) return;
    if (notifiedCapacityRef.current === capacity) return;
    notifiedCapacityRef.current = capacity;
    useToastStore.getState().show(TOAST_OVERFLOW);
  }, [capacity, ordered.length]);

  /** 焦点项失效（被删除 / 首次挂载 / 被裁掉）时退到第一项，保证网格始终有一个 Tab 落点。 */
  const activeId = useMemo<string | null>(() => {
    if (focusedId !== null && visible.some((item) => item.id === focusedId)) return focusedId;
    return visible.length > 0 ? visible[0].id : null;
  }, [focusedId, visible]);

  const registerRef = useCallback((id: string, node: HTMLButtonElement | null): void => {
    if (node === null) {
      nodesRef.current.delete(id);
      return;
    }
    nodesRef.current.set(id, node);
  }, []);

  /** 把 DOM 焦点移到指定 id，同时更新 store，避免下一次重渲染把 tabIndex 挪回去。 */
  const focusItem = useCallback(
    (id: string): void => {
      setFocused(id);
      nodesRef.current.get(id)?.focus();
    },
    [setFocused],
  );

  const moveTo = useCallback((fromId: string, toId: string): void => {
    const current = orderRef.current;
    const from = current.indexOf(fromId);
    const to = current.indexOf(toId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...current];
    next.splice(from, 1);
    next.splice(to, 0, fromId);
    orderRef.current = next;
    setOrder(next);
  }, []);

  /** 拖拽会话：指针在窗口内任意位置移动都算，因此监听挂在 window 上。 */
  const handleDragStart = useCallback(
    (item: DesktopItem): void => {
      draggingRef.current = item.id;
      setDraggingId(item.id);
    },
    [],
  );

  useEffect(() => {
    if (draggingId === null) return;

    const onMove = (event: PointerEvent): void => {
      const active = draggingRef.current;
      if (active === null) return;
      const element = document.elementFromPoint(event.clientX, event.clientY);
      const host = element instanceof Element ? element.closest<HTMLElement>('[data-item-id]') : null;
      const overId = host?.dataset.itemId;
      if (overId === undefined || overId === active) return;
      moveTo(active, overId);
    };

    const onEnd = (): void => {
      draggingRef.current = null;
      setDraggingId(null);
      onReorder?.(orderRef.current);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [draggingId, moveTo, onReorder]);

  const openMenuFor = useCallback(
    (item: DesktopItem): void => {
      const node = nodesRef.current.get(item.id);
      if (node === undefined) {
        onMenu(item, { x: 0, y: 0 });
        return;
      }
      const rect = node.getBoundingClientRect();
      onMenu(item, { x: rect.left, y: rect.bottom });
    },
    [onMenu],
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (activeId === null) return;
    // 行内编辑时方向键归输入框移动光标，网格不再抢键。
    if (editingId !== null) return;
    const index = visible.findIndex((item) => item.id === activeId);
    if (index < 0) return;

    // 菜单键与 Shift+F10 是 Windows 上右键的键盘等价路径（交互规范 §5）。
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const current = visible[index];
      if (current !== undefined) openMenuFor(current);
      return;
    }

    // F2 只对用户添加的项生效：内置应用的标题来自代码，改不了也不该看起来能改。
    if (event.key === 'F2') {
      const current = visible[index];
      if (current === undefined || current.builtin || onStartRename === undefined) return;
      event.preventDefault();
      onStartRename(current);
      return;
    }

    const columns = columnCount > 0 ? columnCount : 1;
    let next = -1;

    switch (event.key) {
      case 'ArrowRight':
        next = index + 1;
        break;
      case 'ArrowLeft':
        next = index - 1;
        break;
      case 'ArrowDown':
        next = index + columns;
        break;
      case 'ArrowUp':
        next = index - columns;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = visible.length - 1;
        break;
      default:
        return;
    }

    // 越界时停在原地，不环绕：环绕会让「按一下下键跳到第一行」这种误操作启动应用。
    if (next < 0 || next >= visible.length) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const target = visible[next];
    if (target !== undefined) focusItem(target.id);
  };

  /** 挂载后若已有归位目标（从应用返回），把焦点送过去。 */
  useEffect(() => {
    if (activeId === null) return;
    const lastLaunchId = useDesktopStore.getState().lastLaunchId;
    if (lastLaunchId === null) return;
    const node = nodesRef.current.get(lastLaunchId);
    if (node === undefined) return;
    node.focus();
  }, [activeId]);

  /**
   * 退出行内编辑后把焦点还给图标按钮。
   *
   * 编辑态渲染的是 div + input，按钮在这期间被卸载，焦点随节点消失落到 body；
   * 不补这一步，键盘用户按完回车就丢失了在网格里的位置。
   */
  const wasEditingRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = wasEditingRef.current;
    wasEditingRef.current = editingId;
    if (previous === null || editingId !== null) return;
    const node = nodesRef.current.get(previous);
    if (node === undefined) return;
    node.focus();
  }, [editingId]);

  return (
    <div
      ref={gridRef}
      className={styles.grid}
      role="grid"
      aria-label="桌面应用"
      data-cols={columnCount}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.row} role="row">
        {visible.map((item) => (
          <div
            key={item.id}
            className={item.id === draggingId ? styles.cellDragging : styles.cell}
            role="gridcell"
          >
            <DesktopIcon
              item={item}
              placement="desktop"
              tabIndex={item.id === activeId ? 0 : -1}
              onActivate={onActivate}
              onMenu={onMenu}
              onFocus={(target) => setFocused(target.id)}
              onDragStart={handleDragStart}
              registerRef={registerRef}
              editing={item.id === editingId}
              editingField={editingField}
              onRenameCommit={(target, title) => onRenameCommit?.(target, title)}
              onRenameCancel={() => onRenameCancel?.()}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
