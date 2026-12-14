/**
 * 路由懒加载骨架。
 *
 * 挂在 `Suspense` 的 fallback 上，chunk 到达即被替换。
 *
 * 两处必须注意的地方：
 * 1. **不转圈**。这里等的是本地 chunk 下载与解析，耗时以百毫秒计；
 *    转圈表达的「等待一个不定长过程」与实际不符，而且 spinner 在
 *    chunk 到达瞬间消失，视觉上比静态骨架更响。
 * 2. **无障碍要说话**。骨架本身对读屏无意义（`aria-hidden`），
 *    必须有一个 `role="status"` 的隐藏文案告知「正在加载」，
 *    否则读屏用户在懒加载期间听不到任何反馈，等同卡死。
 *
 * 容器不设 `aria-busy` 在自身上：`Suspense` 会整体替换这棵子树，
 * `aria-busy` 的生命周期与它表达的语义对不上，写在 `role="status"` 上即可。
 */
import styles from './RouteFallback.module.css';

/** 骨架行数。与常见列表页首屏条数接近，减少 chunk 到达时的高度跳变。 */
const LINE_COUNT = 6;

export function RouteFallback() {
  return (
    <div className={styles.container}>
      <span className="visually-hidden" role="status">
        正在加载
      </span>
      <div className={`${styles.bar} ${styles.title}`} aria-hidden="true" />
      {Array.from({ length: LINE_COUNT }, (_, index) => {
        const isLast = index === LINE_COUNT - 1;
        return (
          <div
            key={index}
            className={`${styles.bar} ${styles.line}${isLast ? ` ${styles.lineShort}` : ''}`}
            aria-hidden="true"
          />
        );
      })}
    </div>
  );
}
