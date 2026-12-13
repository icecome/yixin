/**
 * DesktopShell：桌面壳骨架。
 *
 * 结构（见 `docs/05-desktop/03-视觉规范.md` §2）：
 * ```
 * .shell      锁死一屏，不滚动
 *   .wallpaper  壁纸层（第一版用渐变占位，待设计提供照片）
 *   .rail       左竖栏（玻璃材质）
 *   .stage      桌面舞台，内部不滚动
 *     .grid     自适应列数图标网格
 *   .status     右上状态浮层（玻璃材质）
 * ```
 *
 * 本轮只落地骨架与内置应用图标：用户书签、启动菜单、右键菜单在后续步骤接入，
 * 见 `docs/05-desktop/06-实施路线.md`。
 */
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

import { useIsAuthenticated } from '../../features/session/use-session';
import { visibleApps, type BuiltinApp } from '../../features/desktop/builtin-apps';
import styles from './DesktopShell.module.css';

/**
 * 单个桌面图标。
 *
 * 用 button 而不是 div：桌面图标是可聚焦、可键盘激活的控件，
 * 用 div 会丢失 Tab 序与 Enter 语义。
 */
function DesktopIcon({ app, onLaunch }: { app: BuiltinApp; onLaunch: (app: BuiltinApp) => void }) {
  return (
    <button
      type="button"
      className={styles.icon}
      onClick={() => onLaunch(app)}
      data-app={app.key}
    >
      <span className={styles.iconTile} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d={app.iconPath} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className={styles.iconLabel}>{app.title}</span>
    </button>
  );
}

/**
 * 桌面壳。
 */
export function DesktopShell() {
  const navigate = useNavigate();
  const authenticated = useIsAuthenticated();
  const apps = useMemo(() => visibleApps(authenticated), [authenticated]);

  return (
    <div className={styles.shell}>
      <div className={styles.wallpaper} aria-hidden="true" />

      <nav className={styles.rail} aria-label="系统栏">
        <span className={styles.railBrand} aria-hidden="true">
          Y
        </span>
        <span className={styles.railFoot}>
          <button
            type="button"
            className={styles.railButton}
            onClick={() => navigate(authenticated ? '/profile' : '/login')}
            aria-label={authenticated ? '身份设置' : '登录'}
            title={authenticated ? '身份设置' : '登录'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21c0-4 4-6 8-6s8 2 8 6" strokeLinecap="round" />
            </svg>
          </button>
        </span>
      </nav>

      <div className={styles.stage}>
        <div className={styles.grid} role="grid" aria-label="桌面应用">
          <div className={styles.row} role="row">
            {apps.map((app) => (
              <div key={app.key} role="gridcell" className={styles.cell}>
                <DesktopIcon app={app} onLaunch={(target) => navigate(target.route)} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.status} aria-hidden="true">
        <span className={styles.statusDot} />
        <span>{authenticated ? '已登录' : '访客'}</span>
      </div>
    </div>
  );
}
