/**
 * RecallButton：撤回按钮 + 有效撤回倒计时。
 *
 * 撤回不可用时按 `permissions.recallUnavailableReason` 给出人话解释
 * （OPENED / DELIVERED / EXPIRED / STATE），与服务端裁决顺序一致。
 */
import type { LetterPermissions } from '@chisu/shared-types';

import { formatCountdown } from '../../lib/format';
import styles from './RecallButton.module.css';

export interface RecallButtonProps {
  permissions: LetterPermissions;
  /** 剩余秒数（来自服务端绝对截止时间，本地每秒刷新）。 */
  remainingSeconds: number;
  onRecall: () => void;
  /** 请求进行中。 */
  pending?: boolean;
  /** 服务端返回的错误文案（展示在按钮下方）。 */
  errorMessage?: string | null;
  /** 撤回成功后的提示文案。 */
  successMessage?: string | null;
}

const REASON_TEXT: Record<string, string> = {
  OPENED: '对方已拆阅，撤回已关闭',
  DELIVERED: '信件已送达，撤回已关闭',
  EXPIRED: '已超过撤回时限，信件在途中',
  STATE: '当前状态无法撤回',
};

/**
 * 渲染撤回区。
 * @param props 见 {@link RecallButtonProps}。
 */
export function RecallButton({
  permissions,
  remainingSeconds,
  onRecall,
  pending = false,
  errorMessage,
  successMessage,
}: RecallButtonProps) {
  const canRecall = permissions.canRecall && remainingSeconds > 0;

  return (
    <div className={styles.wrapper} data-testid="recall-button">
      {canRecall ? (
        <>
          <button type="button" className={styles.button} onClick={onRecall} disabled={pending}>
            {pending ? '撤回中…' : '撤回这封信'}
          </button>
          <span className={styles.countdown} data-testid="recall-countdown">
            剩余 {formatCountdown(remainingSeconds)}
          </span>
        </>
      ) : (
        <span className={styles.disabled} data-testid="recall-unavailable">
          {permissions.recallUnavailableReason !== null
            ? REASON_TEXT[permissions.recallUnavailableReason] ?? '无法撤回'
            : '撤回已关闭'}
        </span>
      )}
      {errorMessage !== null && errorMessage !== undefined ? (
        <span className={styles.error} role="alert">
          {errorMessage}
        </span>
      ) : null}
      {successMessage !== null && successMessage !== undefined ? (
        <span className={styles.success} role="status">
          {successMessage}
        </span>
      ) : null}
    </div>
  );
}
