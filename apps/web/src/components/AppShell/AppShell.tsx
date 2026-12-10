/**
 * AppShell：全站骨架（顶栏 + 主内容区 + 页脚）。
 *
 * 角色差异只在导航项：
 * - 公共：首页 / 写信 / 编号查信；
 * - 注册：额外「我的邮箱」。
 * 主题切换对所有角色可见，匿名也可用。
 */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

import { AccountMenu } from '../../features/auth/AccountMenu';
import { useTheme } from '../../features/theme/use-theme';
import { useIsAuthenticated } from '../../features/session/use-session';
import styles from './AppShell.module.css';

export interface AppShellProps {
  children: ReactNode;
}

/** 顶栏图标（统一 18px / 1.6 stroke）。 */
function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

/**
 * 渲染页面骨架。
 * @param props 见 {@link AppShellProps}。
 */
export function AppShell({ children }: AppShellProps) {
  const authenticated = useIsAuthenticated();
  const { theme, toggle } = useTheme();

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <NavLink to="/" className={styles.brand} aria-label="YIXIN 信笺 首页">
          <span className={styles.brandMark} aria-hidden="true">
            <MailIcon />
          </span>
          <span className={styles.brandText}>YIXIN</span>
          <span className={styles.brandSub}>普通收信与发信</span>
        </NavLink>

        <nav className={styles.nav} aria-label="主导航">
          <NavLink to="/" end className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}>
            首页
          </NavLink>
          <NavLink
            to="/compose"
            className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}
          >
            写信
          </NavLink>
          <NavLink
            to="/find"
            className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}
          >
            编号查信
          </NavLink>
          {authenticated ? (
            <NavLink
              to="/inbox"
              className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}
            >
              我的邮箱
            </NavLink>
          ) : null}
        </nav>

        <div className={styles.right}>
          <button
            type="button"
            className={styles.themeButton}
            onClick={toggle}
            aria-label={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
          >
            {theme === 'dark' ? '亮色' : '暗色'}
          </button>
          <AccountMenu />
        </div>
      </header>

      <main className={styles.main}>{children}</main>

      <footer className={styles.footer}>
        <span>YIXIN 信笺 · 每封信都有唯一编号</span>
      </footer>
    </div>
  );
}
