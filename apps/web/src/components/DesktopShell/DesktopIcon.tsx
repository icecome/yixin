/**
 * 单个桌面图标。
 *
 * 用 button 而不是 div：桌面图标是可聚焦、可键盘激活的控件，
 * 用 div 会丢失 Tab 序与 Enter 语义。
 *
 * 手势判据（`docs/05-desktop/04-交互规范.md` §6）：长按 500ms 打开上下文菜单；
 * 500ms 内位移超过 10px 转为页内拖拽。两个手势共用同一个起点，靠位移阈值区分，
 * 因此指针按下时必须先记下起点，指针抬起时才决定是「长按」还是「拖拽」还是「单击」。
 *
 * 重命名态换成 div + input 而不是在 button 里嵌 input：嵌套可交互元素在 HTML 里
 * 不合法，点击输入框会冒泡成一次「启动应用」。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { MAX_URL_LENGTH } from '@chisu/shared-types';

import type { DesktopItem } from '../../features/desktop/use-desktop-items';
import styles from './DesktopIcon.module.css';
import { PanelIcon } from './PanelIcon';

/** 长按判定时长，与交互规范一致。 */
const LONG_PRESS_MS = 500;

/** 长按转拖拽的位移阈值（像素）。 */
const DRAG_THRESHOLD_PX = 10;

/** 标题输入上限，与后端 title 字段的长度约束一致。 */
const TITLE_MAX_LENGTH = 40;

/** 图标出现的位置，写进 `data-placement` 供测试区分三处渲染。 */
export type DesktopPlacement = 'desktop' | 'menu' | 'dock';

export interface DesktopIconProps {
  item: DesktopItem;
  placement: DesktopPlacement;
  /** roving tabindex 的值：焦点项为 0，其余为 -1。 */
  tabIndex: number;
  onActivate: (item: DesktopItem) => void;
  /** 右键或长按触发，`point` 是菜单的锚点坐标。 */
  onMenu: (item: DesktopItem, point: { x: number; y: number }) => void;
  onFocus: (item: DesktopItem) => void;
  /** 位移超过阈值时触发，由父级接管后续的落点判定。 */
  onDragStart: (item: DesktopItem) => void;
  registerRef: (id: string, node: HTMLButtonElement | null) => void;
  /** 行内重命名态：为 true 时标签换成输入框。启动菜单不提供重命名，故可省略。 */
  editing?: boolean;
  /** 编辑对象：改标题时预填 title，改链接时预填 target 并按 URL 长度放宽上限。 */
  editingField?: 'title' | 'target';
  /** 回车提交。空串与未改动由调用方丢弃，这里只负责把原始文本交出去。 */
  onRenameCommit?: (item: DesktopItem, title: string) => void;
  onRenameCancel?: () => void;
}

/**
 * 图标方块内的内容交给 PanelIcon：三分支与降级规则集中在那里，
 * 桌面、启动菜单、Dock 三处渲染才能对同一份数据得到同一个结果。
 */
function renderTile(item: DesktopItem): React.ReactElement {
  return (
    <PanelIcon
      svgPath={item.builtin ? item.icon : null}
      icon={item.builtin ? null : item.icon}
      title={item.title}
    />
  );
}

/**
 * 图标按钮。
 *
 * 键盘的 Enter / Space 走 button 原生 click，不在上层再处理一次，
 * 否则一次按键会启动两次。
 */
export function DesktopIcon({
  item,
  placement,
  tabIndex,
  onActivate,
  onMenu,
  onFocus,
  onDragStart,
  registerRef,
  editing = false,
  editingField = 'title',
  onRenameCommit,
  onRenameCancel,
}: DesktopIconProps) {
  const timerRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  /** 长按或拖拽已经消费过本次指针序列，随后的 click 必须丢弃。 */
  const suppressClickRef = useRef(false);
  const draggingRef = useRef(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  /** 编辑对象的当前值：改标题取 title，改链接取 target，两者共用同一套输入框。 */
  const editValue = editingField === 'target' ? item.target : item.title;
  const [draft, setDraft] = useState<string>(editValue);
  /** 提交与取消可能同时触发（回车后失焦），用一个开关保证只结算一次。 */
  const settledRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    setDraft(editValue);
    settledRef.current = false;
    const node = inputRef.current;
    if (node === null) return;
    node.focus();
    node.select();
  }, [editing, editValue]);

  const clearTimer = useCallback((): void => {
    if (timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>): void => {
    // 只认主键：右键走 contextmenu，中键与次键不参与手势。
    if (event.button !== 0) return;
    const point = { x: event.clientX, y: event.clientY };
    originRef.current = point;
    suppressClickRef.current = false;
    draggingRef.current = false;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      suppressClickRef.current = true;
      onMenu(item, point);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>): void => {
    const origin = originRef.current;
    if (origin === null || draggingRef.current) return;
    const distance = Math.hypot(event.clientX - origin.x, event.clientY - origin.y);
    if (distance <= DRAG_THRESHOLD_PX) return;
    clearTimer();
    draggingRef.current = true;
    suppressClickRef.current = true;
    onDragStart(item);
  };

  const endPointer = (): void => {
    clearTimer();
    originRef.current = null;
    draggingRef.current = false;
  };

  const handleClick = (): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onActivate(item);
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    suppressClickRef.current = true;
    onMenu(item, { x: event.clientX, y: event.clientY });
  };

  const commit = (): void => {
    if (settledRef.current) return;
    settledRef.current = true;
    onRenameCommit?.(item, draft);
  };

  const cancel = (): void => {
    if (settledRef.current) return;
    settledRef.current = true;
    onRenameCancel?.();
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      commit();
      return;
    }
    if (event.key === 'Escape') {
      // 先吞掉：桌面壳与启动菜单都在上层听 Esc，冒泡会把弹层一起关掉。
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  };

  if (editing) {
    return (
      <div
        className={styles.icon}
        data-item-id={item.id}
        data-placement={placement}
        data-builtin={item.builtin ? 'true' : 'false'}
        data-editing="true"
      >
        <span className={styles.iconTile} aria-hidden="true">
          {renderTile(item)}
        </span>
        <input
          ref={inputRef}
          className={styles.iconInput}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleInputKeyDown}
          onBlur={commit}
          aria-label={editingField === 'target' ? `编辑链接 ${item.title}` : `重命名 ${item.title}`}
          maxLength={editingField === 'target' ? MAX_URL_LENGTH : TITLE_MAX_LENGTH}
          spellCheck={false}
          autoComplete="off"
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      ref={(node): void => {
        registerRef(item.id, node);
      }}
      className={styles.icon}
      tabIndex={tabIndex}
      onClick={handleClick}
      onFocus={() => onFocus(item)}
      onContextMenu={handleContextMenu}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={endPointer}
      data-item-id={item.id}
      data-placement={placement}
      data-builtin={item.builtin ? 'true' : 'false'}
      data-app={item.builtin ? item.id.replace('builtin:', '') : undefined}
    >
      <span className={styles.iconTile} aria-hidden="true">
        {renderTile(item)}
      </span>
      <span className={styles.iconLabel}>{item.title}</span>
    </button>
  );
}
