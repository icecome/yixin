/**
 * 首页：公共主任务板。
 *
 * 信息架构（已确认）：
 * - 唯一主任务：写一封信（Hero 实心按钮）；
 * - 次级入口：凭编号查信（Hero 描边按钮）；
 * - 注册用户额外有「我的邮箱」，匿名用户是「了解账号」。
 *
 * 为什么没有下方卡片网格：它与 Hero 同目标、同屏可见、描述文案与 Hero lead 重复，
 * 不提供新信息，只稀释主按钮的视觉权重。顶栏导航承担「去哪」，Hero 承担「现在做什么」。
 */
import { Link } from 'react-router-dom';

import { useIsAuthenticated } from '../../features/session/use-session';
import { useMeLetters } from '../../features/letters/public-api';
import styles from './HomePage.module.css';

/** 线性图标（统一 18px / 1.6 stroke，跟随文字色）。 */
function InboxIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function AccountIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  );
}

/**
 * 首页。
 */
export function HomePage() {
  const authenticated = useIsAuthenticated();
  const lettersQuery = useMeLetters({ limit: 3 }, authenticated);
  const total = lettersQuery.data?.items.length ?? 0;

  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.heroCopy}>
          <h1 id="home-title" className={styles.title}>
            把想说的话，写成一封信。
          </h1>
          <p className={styles.lead}>
            {authenticated
              ? '当前邮箱下的发出与收到信件都能在这里查看，也可以凭编号查看指定单封。'
              : '无需注册即可写信；凭信件编号，可查看指定那一封信。'}
          </p>
          <div className={styles.heroActions}>
            <Link to="/compose" className={styles.primary}>
              写一封信
            </Link>
            <Link to="/find" className={styles.outline}>
              凭编号查信
            </Link>
          </div>
        </div>
        <div className={styles.stamp} aria-hidden="true">
          <span className={styles.stampLabel}>LETTER NO.</span>
          <span className={styles.stampValue}>YX-YYYYMMDD-XXXX</span>
        </div>
      </section>

      {authenticated ? (
        <p className={styles.accountHint}>
          <InboxIcon />
          <span>
            最近 {total > 0 ? `${total} 封` : '暂无'}往来 ·
            <Link to="/inbox" className={styles.accountLink}>
              打开我的邮箱
            </Link>
          </span>
        </p>
      ) : (
        <p className={styles.accountHint}>
          <AccountIcon />
          <span>
            想用邮箱查看多封往来？
            <Link to="/login" className={styles.accountLink}>
              了解账号
            </Link>
          </span>
        </p>
      )}
    </div>
  );
}
