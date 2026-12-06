/**
 * LetterCard：信箱列表条目。
 */
import { Link } from 'react-router-dom';

import type { LetterSummary } from '@chisu/shared-types';

import { formatDateTime, truncate } from '../../lib/format';
import { StatusBadge } from '../StatusBadge/StatusBadge';
import styles from './LetterCard.module.css';

export interface LetterCardProps {
  letter: LetterSummary;
  /** 当前用户视角（决定展示"来自谁"还是"寄给谁"）。 */
  perspective: 'sender' | 'recipient';
}

/**
 * 渲染信件摘要卡片。
 * @param props 见 {@link LetterCardProps}。
 */
export function LetterCard({ letter, perspective }: LetterCardProps) {
  const counterpart = perspective === 'sender' ? letter.recipient : letter.sender;
  const timeText =
    letter.sentAt !== null ? formatDateTime(letter.sentAt) : formatDateTime(letter.updatedAt);
  const title = letter.subject !== null && letter.subject.length > 0 ? letter.subject : '（无题）';

  return (
    <Link to={`/letters/${letter.id}`} className={styles.card} data-testid="letter-card">
      <div className={styles.head}>
        <span className={styles.counterpart}>
          {perspective === 'sender' ? `寄给 ${counterpart.displayName}` : `来自 ${counterpart.displayName}`}
        </span>
        <span className={styles.time}>{timeText}</span>
      </div>
      <div className={styles.titleRow}>
        <h3 className={styles.title}>{title}</h3>
        <StatusBadge status={letter.status} />
        {letter.hasUnreadReply ? <span className={styles.unread}>有新回信</span> : null}
      </div>
      <p className={styles.preview}>{truncate(letter.preview, 90)}</p>
      {letter.etaAt !== null && letter.deliveredAt === null ? (
        <p className={styles.eta}>预计 {formatDateTime(letter.etaAt)} 抵达</p>
      ) : null}
    </Link>
  );
}
