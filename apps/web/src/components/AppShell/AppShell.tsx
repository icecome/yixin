/**
 * AppShell：应用顶栏与可选页脚。
 *
 * 桌面化后骨架拆成两层：本组件只提供顶栏（品牌 / 导航 / 主题 / 身份）
 * 与页脚，高度与滚动区由 `AppView` 的 `.appView` / `.appViewBody` 承担。
 * 因此这里不再声明任何高度，也不再有主内容区——全屏应用模型下
 * 滚动权统一交给 `.appViewBody`。
 *
 * 角色差异只在导航项：
 * - 公共：首页 / 写信 / 编号查信；
 * - 注册：额外「我的邮箱」。
 * 主题切换对所有角色可见，匿名也可用。
 */
import { NavLink } from 'react-router-dom';

import { AccountMenu } from '../../features/auth/AccountMenu';
import { useTheme } from '../../features/theme/use-theme';
import { useIsAuthenticated } from '../../features/session/use-session';
import styles from './AppShell.module.css';

export interface AppShellProps {
  /**
   * 返回桌面回调。
   *
   * 只有应用容器内的页面才需要返回桌面，桌面本身不传；
   * 传入时顶栏左侧渲染「返回桌面」按钮，这是焦点回位的入口之一
   * （另一入口是 Esc，由 `AppView` 监听）。
   */
  onBackToDesktop?: () => void;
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
 * 渲染应用顶栏。
 * @param props 见 {@link AppShellProps}。
 */
export function AppShell({ onBackToDesktop }: AppShellProps) {
  const authenticated = useIsAuthenticated();
  const { theme, toggle } = useTheme();

  return (
    <header className={styles.header}>
      {onBackToDesktop ? (
        <button type="button" className={styles.backButton} onClick={onBackToDesktop}>
          返回桌面
        </button>
      ) : null}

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
  );
}

/**
 * 页脚：只承载一行品牌信息。
 *
 * 是否渲染由 `AppView` 决定（写信页要整屏给纸张，不渲染页脚）；
 * `data-app-footer` 是既有约定，端到端脚本据此区分有无页脚的页面。
 */
export function AppShellFooter() {
  return (
    <footer className={styles.footer} data-app-footer>
      <span>YIXIN 信笺 · 每封信都有唯一编号</span>
    </footer>
  );
}
