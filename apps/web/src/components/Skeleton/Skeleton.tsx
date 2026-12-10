/**
 * Skeleton：加载骨架（列表 / 详情两种形态）。
 *
 * 语义：容器 aria-busy，内含 sr-only 的 role="status" 文案，
 * 视觉骨架对读屏不可见（aria-hidden）。
 *
 * 动效：shimmer 在 prefers-reduced-motion 下由 global.css 全局降级为静态。
 */
import styles from './Skeleton.module.css';

export interface SkeletonListProps {
  /** 骨架卡数量，默认 3。 */
  count?: number;
}

/** 列表骨架：卡片形状占位。 */
export function SkeletonList({ count = 3 }: SkeletonListProps) {
  return (
    <div className={styles.list} aria-busy="true">
      <span className="visually-hidden" role="status">
        正在加载信件
      </span>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={styles.card} aria-hidden="true">
          <div className={`${styles.bar} ${styles.barMeta}`} />
          <div className={`${styles.bar} ${styles.barTitle}`} />
          <div className={`${styles.bar} ${styles.barBody}`} />
          <div className={`${styles.bar} ${styles.barTail}`} />
        </div>
      ))}
    </div>
  );
}

/** 详情骨架：标题 + 正文行。 */
export function SkeletonDetail() {
  return (
    <div className={styles.detail} aria-busy="true">
      <span className="visually-hidden" role="status">
        正在加载信件
      </span>
      <div className={`${styles.bar} ${styles.barTitle}`} aria-hidden="true" />
      {[100, 82, 100, 82, 100, 60].map((width, index) => (
        <div
          key={index}
          className={`${styles.bar} ${styles.barLine}`}
          style={{ width: `${width}%` }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
