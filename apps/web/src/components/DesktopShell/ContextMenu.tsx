/**
 * 右键菜单：桌面图标与启动菜单项共用同一条通道。
 *
 * 菜单项矩阵见 `docs/05-desktop/04-交互规范.md` §3.1：内置应用与用户书签都有
 * 「打开」「钉到桌面 / 从桌面移除」「隐藏」，只有用户书签有「重命名」「编辑链接」「删除」。
 *
 * 两个易混动作必须分开呈现，文案不可合并：
 * - 从桌面移除只改 `placement`，数据仍在启动菜单里，文案写明「仍可在启动菜单找到」；
 * - 删除是真删除，文案写明「永久删除，不可恢复」。
 *
 * 没有接手柄的动作不渲染：面板写操作来自 T08 的 query 层，在那之前
 * 菜单里不出现点了没反应的死项，也不出现「即将支持」这类占位。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { DesktopItem } from '../../features/desktop/use-desktop-items';
import type { DesktopPlacement } from './DesktopIcon';
import styles from './ContextMenu.module.css';

/** 菜单锚点与作用对象。`point` 是视口坐标，来自指针事件或键盘焦点框。 */
export interface ContextMenuTarget {
  item: DesktopItem;
  /** 该项当前所在的位置，决定菜单出现「钉到桌面」还是「从桌面移除」。 */
  placement: DesktopPlacement;
  point: { x: number; y: number };
}

export interface ContextMenuProps {
  /** 为 null 时不渲染。 */
  target: ContextMenuTarget | null;
  onClose: () => void;
  onOpen: (item: DesktopItem) => void;
  /** 以下手柄由调用方按可用能力传入，缺省即不渲染对应菜单项。 */
  onPin?: (item: DesktopItem) => void;
  onUnpin?: (item: DesktopItem) => void;
  onRename?: (item: DesktopItem) => void;
  onEditLink?: (item: DesktopItem) => void;
  onToggleHidden?: (item: DesktopItem) => void;
  onDelete?: (item: DesktopItem) => void;
}

interface MenuEntry {
  key: string;
  label: string;
  /** 危险动作的视觉降权与文案提示，不靠颜色单独表达。 */
  danger: boolean;
  run: () => void;
}

/** 菜单与视口边缘的最小间距，避免贴边后描边被裁掉。 */
const EDGE_MARGIN_PX = 8;

export function ContextMenu({
  target,
  onClose,
  onOpen,
  onPin,
  onUnpin,
  onRename,
  onEditLink,
  onToggleHidden,
  onDelete,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [focusedIndex, setFocusedIndex] = useState(0);

  const entries = useMemo<MenuEntry[]>(() => {
    if (target === null) return [];
    const { item, placement } = target;
    const list: MenuEntry[] = [
      {
        key: 'open',
        label: '打开',
        danger: false,
        run: () => onOpen(item),
      },
    ];

    // 内置应用不落库，落位无处持久化，因此不提供钉桌面与移除：
    // 传了手柄会得到一个点了没反应的死项。
    if (item.builtin) return list;

    if (placement === 'desktop') {
      if (onUnpin !== undefined) {
        list.push({
          key: 'unpin',
          label: '从桌面移除，仍可在启动菜单找到',
          danger: false,
          run: () => onUnpin(item),
        });
      }
    } else if (onPin !== undefined) {
      list.push({
        key: 'pin',
        label: '钉到桌面',
        danger: false,
        run: () => onPin(item),
      });
    }

    if (onRename !== undefined) {
      list.push({
        key: 'rename',
        label: '重命名',
        danger: false,
        run: () => onRename(item),
      });
    }

    if (onEditLink !== undefined) {
      list.push({
        key: 'edit-link',
        label: '编辑链接',
        danger: false,
        run: () => onEditLink(item),
      });
    }

    // 隐藏两处都提供，文案随当前状态翻转：隐藏项不在桌面上，唯一入口就是
    // 启动菜单里的这一条；只给「隐藏」不给「取消隐藏」，用户就再也放不回来。
    if (onToggleHidden !== undefined) {
      list.push({
        key: 'hide',
        label: item.hidden ? '取消隐藏' : '隐藏',
        danger: false,
        run: () => onToggleHidden(item),
      });
    }

    if (onDelete !== undefined) {
      list.push({
        key: 'delete',
        label: '永久删除，不可恢复',
        danger: true,
        run: () => onDelete(item),
      });
    }

    return list;
  }, [target, onOpen, onPin, onUnpin, onRename, onEditLink, onToggleHidden, onDelete]);

  /**
   * 定位：先落在锚点，再按菜单自身尺寸夹到视口内。
   * 必须在 layout 阶段量，否则首帧会闪一下错位再跳回来。
   */
  useLayoutEffect(() => {
    if (target === null) return;
    const node = menuRef.current;
    const width = node === null ? 0 : node.offsetWidth;
    const height = node === null ? 0 : node.offsetHeight;
    const maxX = window.innerWidth - width - EDGE_MARGIN_PX;
    const maxY = window.innerHeight - height - EDGE_MARGIN_PX;
    setPosition({
      x: Math.max(EDGE_MARGIN_PX, Math.min(target.point.x, maxX)),
      y: Math.max(EDGE_MARGIN_PX, Math.min(target.point.y, maxY)),
    });
    setFocusedIndex(0);
  }, [target]);

  /** 打开后把焦点送进菜单，键盘用户不必再 Tab 一次。 */
  useEffect(() => {
    if (target === null) return;
    const node = menuRef.current;
    if (node === null) return;
    const first = node.querySelector<HTMLElement>('[role="menuitem"]');
    first?.focus();
  }, [target]);

  /** 点击菜单外、页面滚动、窗口尺寸变化都关闭：菜单锚在视口坐标上，锚点失效就没有意义。 */
  useEffect(() => {
    if (target === null) return;
    const onPointerDown = (event: PointerEvent): void => {
      const node = menuRef.current;
      if (node === null) return;
      if (event.target instanceof Node && node.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [target, onClose]);

  const runEntry = useCallback(
    (entry: MenuEntry): void => {
      entry.run();
      onClose();
    },
    [onClose],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>): void => {
      if (entries.length === 0) return;
      let next = focusedIndex;
      if (event.key === 'ArrowDown') {
        next = focusedIndex + 1;
      } else if (event.key === 'ArrowUp') {
        next = focusedIndex - 1;
      } else if (event.key === 'Home') {
        next = 0;
      } else if (event.key === 'End') {
        next = entries.length - 1;
      } else if (event.key === 'Escape') {
        // 先吞掉再关闭：桌面壳与 AppView 都在 document 上听 Esc。
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      } else if (event.key === 'Tab') {
        event.preventDefault();
        onClose();
        return;
      } else {
        return;
      }

      event.preventDefault();
      // 菜单项是线性列表，越界环绕符合原生菜单手感，与桌面网格的「不环绕」不同。
      const bounded = ((next % entries.length) + entries.length) % entries.length;
      setFocusedIndex(bounded);
      const node = menuRef.current;
      if (node === null) return;
      const items = node.querySelectorAll<HTMLElement>('[role="menuitem"]');
      items[bounded]?.focus();
    },
    [entries, focusedIndex, onClose],
  );

  if (target === null || entries.length === 0) return null;

  return (
    <div
      ref={menuRef}
      className={styles.menu}
      role="menu"
      aria-label={`${target.item.title} 的操作`}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry, index) => (
        <button
          key={entry.key}
          type="button"
          role="menuitem"
          tabIndex={index === focusedIndex ? 0 : -1}
          className={entry.danger ? styles.itemDanger : styles.item}
          onClick={() => runEntry(entry)}
          onPointerEnter={() => setFocusedIndex(index)}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}
