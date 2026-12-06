/**
 * ThreadStrip：对话串（同一 rootLetterId 下的往返信件），F-07 要求"回信会话可见"。
 */
import { Link } from 'react-router-dom';

import type { LetterSummary } from '@chisu/shared-types';

import { formatDateTime, formatStatus, truncate } from '../../lib/format';
import styles from './ThreadStrip.module.css';

export interface ThreadStripProps {
  items: LetterSummary[];
  /** 当前用户视角，用于高亮"我"的信。 */
  myRole?: 'sender' | 'recipient';
  /** 当前正在查看的信件 id。 */
  currentLetterId?: string | null;
}

/**
 * 渲染横向/纵向串列。
 * @param props 见 {@link ThreadStripProps}。
 */
export function ThreadStrip({ items, currentLetterId }: ThreadStripProps) {
  const ordered = [...items].sort((left, right) => {
    const leftTime = new Date(left.createdAt).getTime();
    const rightTime = new Date(right.createdAt).getTime();
    return leftTime - rightTime;
  });

  return (
    <ol className={styles.strip} data-testid="thread-strip">
      {ordered.map((item, index) => {
        const active = currentLetterId !== null && currentLetterId !== undefined && item.id === currentLetterId;
        const title = item.subject !== null && item.subject.length > 0 ? item.subject : '（无题）';
        return (
          <li key={item.id} className={styles.item}>
            <span className={styles.index}>{index + 1}</span>
            <Link
              to={`/letters/${item.id}`}
              className={active ? `${styles.link} ${styles.active}` : styles.link}
              aria-current={active ? 'page' : undefined}
            >
              <span className={styles.title}>{title}</span>
              <span className={styles.meta}>
                {formatStatus(item.status)} · {formatDateTime(item.createdAt)}
              </span>
              <span className={styles.preview}>{truncate(item.preview, 60)}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
