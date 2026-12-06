/**
 * AppShell：全站骨架（顶栏 + 主内容区）。
 */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

import { AccountMenu } from '../../features/auth/AccountMenu';
import styles from './AppShell.module.css';

export interface AppShellProps {
  children: ReactNode;
}

/**
 * 渲染页面骨架。
 * @param props 见 {@link AppShellProps}。
 */
export function AppShell({ children }: AppShellProps) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <NavLink to="/mailbox" className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true" />
          <span className={styles.brandText}>迟素</span>
          <span className={styles.brandSub}>慢一点的信</span>
        </NavLink>
        <nav className={styles.nav} aria-label="主导航">
          <NavLink
            to="/mailbox"
            className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}
          >
            信箱
          </NavLink>
          <NavLink
            to="/compose"
            className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}
          >
            写信
          </NavLink>
          <NavLink
            to="/profile"
            className={({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink)}
          >
            身份
          </NavLink>
        </nav>
        <div className={styles.right}>
          <AccountMenu />
        </div>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>
        <span>迟素 · 让时间参与表达</span>
      </footer>
    </div>
  );
}
