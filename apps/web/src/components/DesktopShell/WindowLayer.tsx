/**
 * WindowLayer：桌面之上的窗口层。
 *
 * ═══ 布局契约 ═══
 * `.windowLayer` 是 `position: absolute; inset: 0; pointer-events: none`：
 *   - 绝对铺满桌面壳，但**不吃桌面图标的点击**（桌面空白处仍能右键、单击取消选择）；
 *   - 每个 `.window` 自己恢复 `pointer-events: auto`。
 * 这一层自身不滚动（`overflow: hidden`），滚动在各窗口的 `.window.body` 内，
 * 桌面锁死一屏的前提因此不被破坏（02-布局地基 §3）。
 *
 * ═══ 路由投影的时机 ═══
 * 用 `useEffect` 在 pathname 变化后投影，而不是在渲染期调用 store：
 * 渲染期写 store 会触发「更新一个组件时更新另一个组件」，React 会警告，
 * 多窗口时还会因为 setState-in-render 造成一帧闪烁。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { BUILTIN_APPS } from '../../features/desktop/builtin-apps';
import { useWindowStore, visibleWindows } from '../../features/desktop/window-store';
import { activeAppForPath, windowForPath } from '../../features/desktop/window-route';
import { claimWindowActionHost, useWindowActions } from '../../features/desktop/window-actions';
import { AppWindow } from './AppWindow';
import styles from './WindowLayer.module.css';

export interface WindowLayerProps {
  /** 窗口 id → 标题栏右侧动作。由页面层按应用注入（如写信的写作/预览切换）。 */
  actions?: Partial<Record<string, React.ReactNode>>;
  /** 窗口 id → 内容。只有该窗口被打开时才渲染，保证 max 剪裁逻辑只有一个来源。 */
  children?: (windowId: string) => React.ReactNode;
}

/** 内置应用的图标路径表：标题栏与桌面图标共用同一份 path。 */
const ICON_BY_ID: Readonly<Record<string, string>> = Object.fromEntries(
  BUILTIN_APPS.map((app) => [app.key, app.iconPath]),
);

/**
 * 读取舞台尺寸。
 *
 * 用 ResizeObserver 而不是 window.innerWidth：窗口层铺在桌面壳里，
 * 桌面壳可能被将来的侧栏/内边距收窄，用视口宽度会让最大化窗口溢出。
 */
function useStageSize(nodeRef: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 1440, height: 900 });
  useEffect(() => {
    const node = nodeRef.current;
    if (node === null) return;
    const read = (): void => {
      const next = {
        width: Math.round(node.clientWidth) || 1440,
        height: Math.round(node.clientHeight) || 900,
      };
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    window.addEventListener('resize', read);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [nodeRef]);
  return size;
}

/**
 * 窗口层。
 *
 * @param props 见 {@link WindowLayerProps}。
 */
export function WindowLayer({ actions, children }: WindowLayerProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const viewport = useStageSize(layerRef);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const windows = useWindowStore((state) => state.windows);
  const activeId = useWindowStore((state) => state.activeId);
  const openWindow = useWindowStore((state) => state.open);
  const setTitle = useWindowStore((state) => state.setTitle);
  const close = useWindowStore((state) => state.close);

  /** 路由投影：打开 / 激活窗口，并记录哪些窗口内容区不套窗口级留白（整窗三栏的页面）。 */
  useEffect(() => {
    const route = windowForPath(pathname);
    if (route === null) return;
    const existing = useWindowStore.getState().windows[route.id];
    if (existing === undefined) {
      openWindow({ id: route.id, title: route.title }, viewport);
      return;
    }
    // 已存在：只更新标题与置顶。不重建几何，用户调过的位置要保留
    setTitle(route.id, route.title);
    useWindowStore.getState().activate(route.id);
    // viewport 只用于首次打开时的默认几何；变化时不应重新打开的窗口
  }, [pathname, openWindow, setTitle]);

  /**
   * 关闭窗口时把 URL 收回桌面。
   *
   * 不这样做的话，关掉写信窗口后 URL 仍是 `/compose`，
   * 刷新一次窗口又会冒出来 —— 「关闭」就变成了「暂时隐藏」。
   * 这里只处理「当前 activeId 所属窗口被关掉」的情形；
   * 关一个后台窗口不应把用户从正在用的应用踢回桌面。
   */
  const openIds = useMemo(() => Object.keys(windows), [windows]);
  const prevOpenIdsRef = useRef<readonly string[]>(openIds);
  useEffect(() => {
    const prev = prevOpenIdsRef.current;
    prevOpenIdsRef.current = openIds;
    const closed = prev.filter((id) => !openIds.includes(id));
    if (closed.length === 0) return;
    const currentApp = activeAppForPath(pathname);
    if (currentApp !== null && closed.includes(currentApp)) {
      navigate('/');
    }
  }, [openIds, pathname, navigate]);

  const actionDescriptors = useWindowActions();

  /**
   * 声明本层正在为「已注册动作的窗口」渲染标题栏。
   *
   * 页面据此收起页内那份重复的切换。由窗口层显式声明、而不是让页面
   * 自己看注册表：注册是全局的，页面被直接渲染时也会注册，但那时并没有标题栏。
   */
  const hostedIds = useMemo(
    () => actionDescriptors.map((descriptor) => descriptor.windowId).join('|'),
    [actionDescriptors],
  );
  useEffect(() => {
    if (hostedIds.length === 0) return;
    const releases = hostedIds.split('|').map((id) => claimWindowActionHost(id));
    return () => {
      for (const release of releases) release();
    };
  }, [hostedIds]);

  const actionById = useMemo(() => {
    const map: Record<string, () => React.ReactNode> = {};
    for (const d of actionDescriptors) map[d.windowId] = d.render;
    return map;
  }, [actionDescriptors]);

  /** 左段槽位（紧跟图标与标题）：与右段分开，右段按钮变宽变窄不带动它漂移。 */
  const leadingById = useMemo(() => {
    const map: Record<string, () => React.ReactNode> = {};
    for (const d of actionDescriptors) {
      if (d.renderLeading !== undefined) map[d.windowId] = d.renderLeading;
    }
    return map;
  }, [actionDescriptors]);

  const ordered = useMemo(() => visibleWindows(windows), [windows]);

  return (
    <div ref={layerRef} className={styles.layer} data-window-layer>
      {ordered.map((win) => (
        <AppWindow
          key={win.id}
          window={win}
          active={win.id === activeId}
          viewport={viewport}
          iconPath={ICON_BY_ID[win.id]}
          actions={actions?.[win.id] ?? actionById[win.id]?.()}
          leadingActions={leadingById[win.id]?.()}
          /* 写信页：内容区自带标题带（中栏顶部「写信」+ 左栏卡片），窗口标题栏只留控制键 */
          chrome={win.id === 'compose' ? 'bare' : 'standard'}
          // 注册了标题栏动作的页面（写信页）已把内容铺到窗口边缘（三栏 / 侧栏通顶），
          // 不再套 AppWindow 的统一留白；其余页面保持留白。
          bare={leadingById[win.id] !== undefined || actionById[win.id] !== undefined}
        >
          {children?.(win.id)}
        </AppWindow>
      ))}
    </div>
  );
}
