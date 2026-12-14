/**
 * 启动菜单：全量入口的兜底弹层。
 *
 * 与桌面的分工见 `docs/05-desktop/01-形态与信息架构.md` §1：
 * 桌面只放高频项且禁止滚动，菜单放全量项且允许滚动。
 *
 * 三条不变量：
 * - 菜单的滚动区是唯一可滚动层，`overscroll-behavior: contain` 阻止滚动链传回桌面；
 * - Esc 只关菜单不返回桌面：桌面路由上 `AppView` 并未挂载，不存在监听冲突，
 *   但仍由焦点陷阱统一 `preventDefault()`，避免将来桌面内新增 Esc 监听时互相抢；
 * - 关闭后清空搜索词与焦点，下次打开回到全量列表。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useFocusTrap } from '../../features/desktop/use-focus-trap';
import { useMenuSearch } from '../../features/desktop/use-menu-search';
import type { DesktopItem } from '../../features/desktop/use-desktop-items';
import { DesktopIcon } from './DesktopIcon';
import styles from './LaunchMenu.module.css';

export interface LaunchMenuProps {
  /** 是否展开。为 false 时不渲染任何节点。 */
  open: boolean;
  /** 全量入口，包含内置应用与用户书签。 */
  items: readonly DesktopItem[];
  onClose: () => void;
  onActivate: (item: DesktopItem) => void;
  /** 菜单项的右键，与桌面图标走同一条菜单通道。 */
  onMenu: (item: DesktopItem, point: { x: number; y: number }) => void;
}

/**
 * 读取网格当前列数。
 *
 * 在按键时现算而不是挂 ResizeObserver：按键时布局必然已完成，
 * 而观察器需要在每个菜单实例上维护订阅与清理，收益不成正比。
 */
function readColumns(node: HTMLElement | null): number {
  if (node === null) return 1;
  const value = window.getComputedStyle(node).gridTemplateColumns;
  if (value === '' || value === 'none') return 1;
  const count = value.split(' ').filter((part) => part.length > 0).length;
  return count > 0 ? count : 1;
}

export function LaunchMenu({
  open,
  items,
  onClose,
  onActivate,
  onMenu,
}: LaunchMenuProps) {
  const [keyword, setKeyword] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(new Map<string, HTMLButtonElement>());

  const groups = useMenuSearch(items, keyword);
  const flat = useMemo<readonly DesktopItem[]>(
    () => groups.flatMap((group) => group.items),
    [groups],
  );

  /**
   * 当前焦点项。搜索把焦点项过滤掉之后退回第一项，
   * 否则方向键会从已消失的项开始算，按下后焦点凭空跳到列表中间。
   */
  const activeId = useMemo<string | null>(() => {
    if (flat.length === 0) return null;
    if (focusedId !== null && flat.some((item) => item.id === focusedId)) return focusedId;
    return flat[0].id;
  }, [flat, focusedId]);

  const handleEscape = useCallback((): void => {
    onClose();
  }, [onClose]);

  useFocusTrap({
    active: open,
    containerRef: panelRef,
    initialFocusRef: searchRef,
    onEscape: handleEscape,
  });

  useEffect(() => {
    if (open) return;
    setKeyword('');
    setFocusedId(null);
  }, [open]);

  const registerRef = useCallback((id: string, node: HTMLButtonElement | null): void => {
    if (node === null) {
      nodesRef.current.delete(id);
      return;
    }
    nodesRef.current.set(id, node);
  }, []);

  const focusItem = useCallback((id: string): void => {
    setFocusedId(id);
    nodesRef.current.get(id)?.focus();
  }, []);

  /** 菜单内不支持拖拽重排（跨容器拖拽在 `docs/05-desktop/04-交互规范.md` §9 明确不做）。 */
  const handleDragStart = useCallback((): void => {
    // 无落点判定需求，手势识别仍由 DesktopIcon 完成，此处只吞掉回调。
  }, []);

  const handleGridKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>): void => {
      if (flat.length === 0) return;
      const found = activeId === null ? -1 : flat.findIndex((item) => item.id === activeId);
      const index = found < 0 ? 0 : found;
      const columns = readColumns(gridRef.current);
      let next = index;
      if (event.key === 'ArrowRight') {
        next = index + 1;
      } else if (event.key === 'ArrowLeft') {
        next = index - 1;
      } else if (event.key === 'ArrowDown') {
        next = index + columns;
      } else if (event.key === 'ArrowUp') {
        next = index - columns;
      } else if (event.key === 'Home') {
        next = 0;
      } else if (event.key === 'End') {
        next = flat.length - 1;
      } else {
        return;
      }
      event.preventDefault();
      // 越界不环绕：与桌面网格一致，避免长按方向键时焦点在首尾来回跳。
      if (next < 0 || next >= flat.length) return;
      focusItem(flat[next].id);
    },
    [activeId, flat, focusItem],
  );

  const handleSearchKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>): void => {
      // 左右键留给光标移动，只有下键把焦点交进网格。
      if (event.key !== 'ArrowDown') return;
      if (flat.length === 0) return;
      event.preventDefault();
      focusItem(activeId ?? flat[0].id);
    },
    [activeId, flat, focusItem],
  );

  if (!open) return null;

  return (
    <>
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className={styles.menu}
        role="dialog"
        aria-modal="false"
        aria-label="启动菜单"
      >
        <div className={styles.panel}>
          <div className={styles.searchRow}>
            <input
              ref={searchRef}
              className={styles.search}
              type="search"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="搜索应用与书签"
              aria-label="搜索应用与书签"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className={styles.scroll}>
            {flat.length === 0 ? (
              <p className={styles.empty}>没有匹配的入口</p>
            ) : (
              groups.map((group) => (
                <section key={group.title} className={styles.group}>
                  <h2 className={styles.groupTitle}>{group.title}</h2>
                  <div
                    ref={group.title === groups[0].title ? gridRef : undefined}
                    className={styles.grid}
                    role="grid"
                    aria-label={`${group.title}入口`}
                    onKeyDown={handleGridKeyDown}
                  >
                    <div className={styles.row} role="row">
                      {group.items.map((item) => (
                        <div key={item.id} className={styles.cell} role="gridcell">
                          <DesktopIcon
                            item={item}
                            placement="menu"
                            tabIndex={item.id === activeId ? 0 : -1}
                            onActivate={onActivate}
                            onMenu={onMenu}
                            onFocus={(target) => setFocusedId(target.id)}
                            onDragStart={handleDragStart}
                            registerRef={registerRef}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  );
}
