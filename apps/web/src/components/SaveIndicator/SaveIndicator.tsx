/**
 * SaveIndicator：自动保存状态提示（F-04 的可观测出口）。
 */
import type { AutosaveStatus } from '../../features/letters/useAutosave';
import { formatFullDateTime } from '../../lib/format';
import styles from './SaveIndicator.module.css';

export interface SaveIndicatorProps {
  status: AutosaveStatus;
  /** 最近一次成功保存的时间戳（毫秒）。 */
  lastSavedAt: number | null;
  /** 错误/冲突文案。 */
  errorMessage?: string | null;
  /** 冲突时的确认回调（由上层决定如何处理）。 */
  onResolveConflict?: () => void;
  /** 失败重试。 */
  onRetry?: () => void;
}

/** 状态 → 文案。 */
const LABELS: Record<AutosaveStatus, string> = {
  IDLE: '尚未修改',
  TYPING: '正在整理…',
  SAVING: '正在保存…',
  SAVED: '已自动保存',
  SAVED_LOCAL: '已暂存于本地',
  CONFLICT: '保存冲突',
  ERROR: '保存失败',
};

/**
 * 渲染保存状态条。
 * @param props 见 {@link SaveIndicatorProps}。
 */
export function SaveIndicator({ status, lastSavedAt, errorMessage, onResolveConflict, onRetry }: SaveIndicatorProps) {
  const isProblem = status === 'CONFLICT' || status === 'ERROR';
  const className = [styles.indicator, styles[status.toLowerCase()] ?? '', isProblem ? styles.problem : '']
    .filter((part) => part.length > 0)
    .join(' ');

  return (
    <div className={className} role="status" aria-live="polite" data-autosave-status={status}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.label}>{LABELS[status]}</span>
      {status === 'SAVED' && lastSavedAt !== null ? (
        <span className={styles.time}>{formatFullDateTime(new Date(lastSavedAt).toISOString())}</span>
      ) : null}
      {isProblem && errorMessage !== null && errorMessage !== undefined ? (
        <span className={styles.error}>{errorMessage}</span>
      ) : null}
      {status === 'CONFLICT' && onResolveConflict !== undefined ? (
        <button type="button" className={styles.link} onClick={onResolveConflict}>
          查看最新版本
        </button>
      ) : null}
      {status === 'ERROR' && onRetry !== undefined ? (
        <button type="button" className={styles.link} onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}
