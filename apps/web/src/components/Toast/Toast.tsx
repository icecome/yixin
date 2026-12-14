/**
 * 轻提示。
 *
 * 文案逐字固定（PRD P1-08）：调用方只传成品文案，本组件不做拼接与改写。
 *
 * `role="status"` + `aria-live="polite"` 而不是 `alert`：这些提示都是操作成功后的
 * 确认，不打断用户当前的键盘操作；用 `alert` 会让读屏器抢断焦点。
 */
import { useEffect } from 'react';

import { useToastStore } from '../../features/desktop/toast-store';
import styles from './Toast.module.css';

/** 显示时长。够读完一句 12 字的提示，又不至于挡住下一步操作。 */
const VISIBLE_MS = 2600;

export function Toast() {
  const message = useToastStore((state) => state.message);
  const seq = useToastStore((state) => state.seq);
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    if (message === null) return;
    const timer = window.setTimeout(dismiss, VISIBLE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [message, seq, dismiss]);

  if (message === null) return null;

  return (
    <div className={styles.toast} role="status" aria-live="polite">
      {message}
    </div>
  );
}
