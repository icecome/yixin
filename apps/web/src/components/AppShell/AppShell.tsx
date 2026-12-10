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
  /**
   * 主内容区是否「出血」到整屏。
   *
   * 首页由全屏动画承担展示，需要脱离 `main` 的 1200px 最大宽度与内边距；
   * 其它页面保持原有版心。用显式属性而不是在首页写负边距，
   * 因为负边距会把滚动条宽度、`100vw` 与内边距的差值算错。
   */
  bleed?: boolean;
  /**
   * 主内容区是否吃满剩余视口高度且不产生页面滚动。
   *
   * 写信页要求「一屏一页信纸」：整页高度必须恰好是视口减顶栏减页脚，
   * 纸张才能按剩余空间定尺寸。用整页滚动 + JS 测高会在页脚与内边距上
   * 反复对不齐，交给 flex 布局更稳。
   */
  fill?: boolean;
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
export function AppShell({ children, bleed = false, fill = false }: AppShellProps) {
  const authenticated = useIsAuthenticated();
  const { theme, toggle } = useTheme();

  return (
    <div className={fill ? styles.shellFill : styles.shell}>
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

      <main
        className={[bleed ? styles.mainBleed : styles.main, fill ? styles.mainFill : ""]
          .filter((name) => name.length > 0)
          .join(" ")}
      >
        {children}
      </main>

      {/* 出血页与整屏页都不渲染页脚：它们要占满视口，页脚只会挤掉可用高度 */}
      {bleed || fill ? null : (
        <footer className={styles.footer} data-app-footer>
          <span>YIXIN 信笺 · 每封信都有唯一编号</span>
        </footer>
      )}
    </div>
  );
}
