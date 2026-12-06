/**
 * StatusBadge：信件状态胶囊。
 */
import { formatStatus } from '../../lib/format';
import styles from './StatusBadge.module.css';

/** 状态分组 → 视觉基调。 */
const TONE_BY_STATUS: Record<string, string> = {
  DRAFT: 'muted',
  SEALED: 'warm',
  SENT: 'transit',
  IN_TRANSIT: 'transit',
  DELIVERED: 'calm',
  OPENED: 'calm',
  REPLIED: 'calm',
  RECALLED: 'warn',
  FAILED: 'warn',
  ARCHIVED: 'muted',
};

export interface StatusBadgeProps {
  status: string;
}

/**
 * 渲染状态胶囊。
 * @param props 见 {@link StatusBadgeProps}。
 */
export function StatusBadge({ status }: StatusBadgeProps) {
  const tone = TONE_BY_STATUS[status] ?? 'muted';
  return (
    <span className={`${styles.badge} ${styles[tone] ?? styles.muted}`} data-status={status}>
      {formatStatus(status)}
    </span>
  );
}
