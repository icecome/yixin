/**
 * 危险操作确认弹层。
 *
 * 只做一件事：把「不可逆」写在按钮上并让用户再点一次。
 * 文案由调用方给全（对象 + 后果），本组件不生成句子——
 * 组件猜不出「删的是哪个书签」，拼出来的泛化警示没有信息量。
 *
 * 结构照 `pages/auth/AuthPage.tsx` 已跑通的弹层：遮罩点击关闭、
 * `useFocusTrap` 接管 Esc 与 Tab 循环、关闭后焦点回到触发元素。
 */
import { useRef } from 'react';

import { useFocusTrap } from '../../features/desktop/use-focus-trap';
import styles from './ConfirmDialog.module.css';

export interface ConfirmDialogProps {
  /** 为 null 时不渲染。 */
  open: boolean;
  /** 弹层标题，写明操作对象。 */
  title: string;
  /** 后果说明，必须写明不可逆性。 */
  description: string;
  /** 确认按钮文案，动词开头且点明后果。 */
  confirmLabel: string;
  /** 取消按钮文案。 */
  cancelLabel?: string;
  /** 确认中时禁用两个按钮，避免重复提交。 */
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = '取消',
  pending = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useFocusTrap({
    active: open,
    containerRef: dialogRef,
    initialFocusRef: titleRef,
    onEscape: pending ? null : onCancel,
  });

  if (!open) return null;

  return (
    <div
      className={styles.scrim}
      role="presentation"
      onClick={(event) => {
        if (pending) return;
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
        ref={dialogRef}
      >
        <h2 id="confirm-dialog-title" className={styles.title} tabIndex={-1} ref={titleRef}>
          {title}
        </h2>
        <p id="confirm-dialog-description" className={styles.description}>
          {description}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.danger}
            onClick={onConfirm}
            disabled={pending}
          >
            {confirmLabel}
          </button>
          <button type="button" className={styles.cancel} onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
