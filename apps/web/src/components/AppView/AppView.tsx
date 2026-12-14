/**
 * AppView：应用容器。
 *
 * 桌面化后的滚动模型只有一句话：桌面壳锁死视口，应用容器承接滚动。
 * 本组件是这句话的落点——`.appView` 撑满 `#root` 且 `overflow: hidden`，
 * 内部只有 `.appViewBody` 允许 `overflow: auto`，因此
 * `document.documentElement` 的 `scrollHeight` 恒等于 `clientHeight`。
 *
 * 顶栏复用 `AppShell`（品牌 / 导航 / 主题 / 身份），本组件负责三件事：
 * 给它挂上「返回桌面」、把高度切成 header + body 两段、把 body 标记为
 * `data-scroll-container`（`use-sheet-size` 与端到端测试据此定位唯一滚动容器）。
 *
 * 页脚的有无也在这里决定：写信页要把整屏高度让给纸张，其余页面保留页脚。
 */
import { useCallback, useEffect } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { AppShell, AppShellFooter } from '../AppShell/AppShell';
import styles from './AppView.module.css';

export interface AppViewProps {
  children: ReactNode;
}

/** 不渲染页脚的路由：整屏页面需要把高度全部让给内容。 */
const FULLSCREEN_PATHS = new Set<string>(['/compose']);

export function AppView({ children }: AppViewProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const showFooter = !FULLSCREEN_PATHS.has(pathname);

  const backToDesktop = useCallback(() => {
    navigate('/');
  }, [navigate]);

  // Esc 返回桌面：应用内没有更高优先级的弹层时才生效，
  // 因此只在 document 上监听、不 stopPropagation，让弹层先处理自己的 Esc。
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      navigate('/');
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [navigate]);

  return (
    <div className={styles.appView}>
      <div className={styles.appViewHeader}>
        <AppShell onBackToDesktop={backToDesktop} />
      </div>
      <div className={styles.appViewBody} data-scroll-container>
        {children}
      </div>
      {showFooter ? (
        <div className={styles.appViewFooter}>
          <AppShellFooter />
        </div>
      ) : null}
    </div>
  );
}
