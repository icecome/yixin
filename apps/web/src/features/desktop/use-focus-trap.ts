/**
 * 焦点陷阱。
 *
 * 从 `apps/web/src/pages/auth/AuthPage.tsx` 已跑通的弹层模式抽取，只抽三件事：
 * 打开时把焦点送进弹层、Tab 在弹层内首尾循环、关闭时把焦点还给触发元素。
 * `aria-modal` 与 `inert` 不抽：前者是标记不是行为，后者各弹层要求不同。
 *
 * 关闭时恢复焦点放在 effect 的清理函数里，而不是关闭回调里：
 * 这样无论弹层是被 Esc、被遮罩点击、还是被父级卸载关闭，焦点都会回到原处。
 */
import { useEffect } from 'react';
import type { RefObject } from 'react';

/**
 * 可聚焦元素选择器。
 *
 * 每一支都必须排掉 `[tabindex="-1"]`：roving tabindex 的容器（启动菜单、桌面网格）
 * 里只有活动项是 `tabindex="0"`，其余全是 `-1`。若把 `-1` 算进端点，`last` 会落在
 * 浏览器 Tab 根本不会停留的元素上，`document.activeElement === last` 永不成立，
 * 循环分支失效，焦点直接掉出容器。`[disabled]` 同理不可聚焦。
 */
const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]:not([tabindex="-1"])',
  'input:not([disabled]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface FocusTrapOptions {
  /** 是否启用。为 false 时 effect 不挂监听、不改焦点。 */
  active: boolean;
  /** 弹层根节点，Tab 循环范围就是它。 */
  containerRef: RefObject<HTMLElement>;
  /** 打开后首先聚焦的元素，通常是弹层标题；缺省时聚焦容器内第一个可聚焦元素。 */
  initialFocusRef?: RefObject<HTMLElement>;
  /** Esc 的处理函数。传 null 表示该弹层不接管 Esc。 */
  onEscape?: (() => void) | null;
}

/**
 * 把键盘焦点圈在容器内，并在关闭时归还。
 *
 * Esc 的处理挂在本 effect 内而不是调用方的 `onKeyDown`：
 * 弹层是后挂载的，document 上的监听按注册顺序触发，
 * 后注册的监听后执行，因此弹层无法靠「先执行」抢在父级之前。
 * 唯一可靠的办法是 `preventDefault()`，父级必须检查 `defaultPrevented` 再决定是否响应。
 */
export function useFocusTrap({
  active,
  containerRef,
  initialFocusRef,
  onEscape = null,
}: FocusTrapOptions): void {
  useEffect(() => {
    if (!active) return;
    const restoreTarget = document.activeElement;
    const initial = initialFocusRef?.current ?? null;
    if (initial !== null) {
      initial.focus();
    } else {
      const root = containerRef.current;
      root?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && onEscape !== null) {
        // 必须先 preventDefault：父级（AppView）的 Esc 监听检查这个标记，
        // 否则同一次按键既关弹层又退回桌面。
        event.preventDefault();
        onEscape();
        return;
      }
      if (event.key !== 'Tab') return;
      const root = containerRef.current;
      if (root === null) return;
      const focusable = root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (restoreTarget instanceof HTMLElement) restoreTarget.focus();
    };
  }, [active, containerRef, initialFocusRef, onEscape]);
}
