/**
 * EmptyState：空态引导（F-07 要求回信会话有明确空态指引）。
 */
import type { ReactNode } from 'react';

import styles from './EmptyState.module.css';

export interface EmptyStateProps {
  /** 主标题（如「这里还没有信」）。 */
  title: string;
  /** 一句话说明。 */
  description: string;
  /** 可选操作区（按钮 / 链接）。 */
  action?: ReactNode;
}

/**
 * 渲染空态卡片。
 * @param props 见 {@link EmptyStateProps}。
 */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className={styles.wrapper} data-testid="empty-state">
      <p className={styles.title}>{title}</p>
      <p className={styles.description}>{description}</p>
      {action !== undefined ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
