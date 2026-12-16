/**
 * AppWindow：单个应用窗口。
 *
 * ═══ 为什么要三种窗口状态，而不是只做全屏切换 ═══
 * 飞牛桌面（本项目对齐的形态）在桌面之上叠窗口：可拖、可缩、可最小化、
 * 可同时开多个。用户的要求是「不再跳转新页面，而是在桌面打开窗口应用」，
 * 因此全屏切换不够，必须有真实窗口。
 *
 * ═══ 焦点模型：不做焦点陷阱 ═══
 * 窗口是 `role="dialog"` 但 `aria-modal="false"`：多窗口并存时，
 * 把一个窗口做成焦点陷阱会让键盘用户永远出不去。
 * 陷阱只用于模态弹层（`ConfirmDialog`），窗口本身靠「点哪层激活哪层」。
 *
 * ═══ 尺寸与位置由 store 给出，组件不自己持有 ═══
 * 组件只把拖动 / 缩放的增量换算成新几何，交给 `move`。
 * 这样 Dock、启动菜单、键盘快捷键都能改同一个窗口，不会出现两份几何。
 */
import { useCallback, useRef, type ReactNode } from 'react';

import { readErrorMessage } from '../../lib/http';
import { useWindowStore, type AppWindow as AppWindowState } from '../../features/desktop/window-store';
import styles from './AppWindow.module.css';

/** 八个缩放方向。左上 / 右上 / 左下 / 右下 同时改两轴。 */
type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** 拖动 / 缩放时贴在视口上的最小可见量（px）：保证标题栏始终能抓回来。 */
const MIN_VISIBLE = 48;

export interface AppWindowProps {
  window: AppWindowState;
  /** 是否是当前激活窗口（决定阴影与标题栏强调）。 */
  active: boolean;
  /** 舞台尺寸，用于把几何钳制在可见范围内。 */
  viewport: { width: number; height: number };
  /** 标题栏图标（内联 SVG path，24×24 视口）。 */
  iconPath?: string;
  /** 标题栏左侧的动作（紧跟图标与标题）：作用于左侧栏的控件放这里，避免在右段里漂移。 */
  leadingActions?: ReactNode;
  /** 标题栏右侧的应用内动作（例如写信的「预览」切换）。 */
  actions?: ReactNode;
  /** 内容区不套窗口级留白：整窗三栏 / 信纸类页面自己把栏铺到窗口边缘。 */
  bare?: boolean;
  /** 标题栏形态：'standard' 图标 + 标题 + 底线；'bare' 仅保留窗口控制与动作（写信页：内容区自带标题带）。 */
  chrome?: 'standard' | 'bare';
  children: ReactNode;
}

/** 把几何钳制在舞台内，只保留最小可见量。 */
function clampToViewport(
  geo: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const maxX = viewport.width - MIN_VISIBLE;
  const maxY = viewport.height - MIN_VISIBLE;
  return {
    ...geo,
    x: Math.min(Math.max(MIN_VISIBLE - geo.width, geo.x), maxX),
    y: Math.min(Math.max(0, geo.y), maxY),
  };
}

/**
 * 应用窗口。
 *
 * @param props 见 {@link AppWindowProps}。
 */
export function AppWindow({ window: win, active, viewport, iconPath, leadingActions, actions, bare = false, chrome = 'standard', children }: AppWindowProps) {
  const activate = useWindowStore((state) => state.activate);
  const close = useWindowStore((state) => state.close);
  const minimize = useWindowStore((state) => state.minimize);
  const toggleMaximize = useWindowStore((state) => state.toggleMaximize);
  const move = useWindowStore((state) => state.move);

  const nodeRef = useRef<HTMLElement | null>(null);
  /** 指针会话的起点快照：拖动与缩放都据此算增量，避免逐帧累积误差。 */
  const dragRef = useRef<{
    mode: 'move' | ResizeEdge;
    startX: number;
    startY: number;
    origin: { x: number; y: number; width: number; height: number };
  } | null>(null);

  /**
   * 拖动 / 缩放会话。
   *
   * ═══ 为什么不用 useEffect 管生命周期 ═══
   * 旧实现把「挂 pointermove」放在一个依赖 win.geometry 的 effect 里。
   * 拖动第一帧就会改几何 → effect cleanup 移除监听 → 重挂时 dragRef 已被
   * 首页判断清掉，监听不再挂上，于是「点标题栏拖不动」。
   * 现在改为：指针按下时同步挂监听，指针抬起时拆除。几何变化与监听生命周期
   * 彻底解耦，重渲染不再打断拖动。
   */
  const attachDragListeners = useCallback(() => {
    const onMove = (event: PointerEvent): void => {
      const session = dragRef.current;
      if (session === null) return;
      const dx = event.clientX - session.startX;
      const dy = event.clientY - session.startY;
      const origin = session.origin;
      const next = { ...origin };

      if (session.mode === 'move') {
        next.x = origin.x + dx;
        next.y = origin.y + dy;
      } else {
        const edge = session.mode;
        if (edge.includes('e')) next.width = origin.width + dx;
        if (edge.includes('s')) next.height = origin.height + dy;
        // 从左边/上边缩放时，位置必须跟着走，否则会「反向拉伸」
        if (edge.includes('w')) {
          next.x = origin.x + dx;
          next.width = origin.width - dx;
        }
        if (edge.includes('n')) {
          next.y = origin.y + dy;
          next.height = origin.height - dy;
        }
      }

      move(windowIdRef.current, clampToViewport(next, viewportRef.current));
    };

    const onEnd = (): void => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }, [move]);

  const begin = useCallback(
    (mode: 'move' | ResizeEdge, event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      // 最大化状态下拖动标题栏 = 还原窗口并跟手（桌面系统的通用行为）。
      // 旧实现在这里直接 return，用户观感是「双击能还原、拖却完全没反应」。
      if (win.maximized) {
        restoreAndDrag(event);
        return;
      }
      event.preventDefault();
      activate(win.id);
      dragRef.current = {
        mode,
        startX: event.clientX,
        startY: event.clientY,
        origin: { ...win.geometry },
      };
      // 拖动时锁住整页光标与选区，避免掠过页面时选中文字
      document.body.style.cursor = mode === 'move' ? 'grabbing' : 'default';
      document.body.style.userSelect = 'none';
      attachDragListeners();
    },
    // restoreAndDrag 与 attachDragListeners 都是稳定引用，依赖已列全
    [activate, attachDragListeners, win.geometry, win.id, win.maximized],
  );

  /**
   * 最大化窗口上按下标题栏：先还原，再以「指针相对标题栏的比例位置」作为新原点继续拖动。
   *
   * 直接还原会让窗口跳到原位置、脱离指针，观感是「拖一下窗口飞走」。
   * 按比例换算能让窗口在指针下原地变小，和 Windows / macOS 一致。
   */
  const restoreAndDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const restored = win.restoreGeometry ?? win.geometry;
      const ratioX = (event.clientX - win.geometry.x) / Math.max(1, win.geometry.width);
      const nextX = event.clientX - restored.width * ratioX;
      const nextY = Math.max(0, event.clientY - 22);
      toggleMaximize(win.id, viewportRef.current);
      move(win.id, { x: Math.round(nextX), y: Math.round(nextY) });
      dragRef.current = {
        mode: 'move',
        startX: event.clientX,
        startY: event.clientY,
        origin: { ...restored, x: Math.round(nextX), y: Math.round(nextY) },
      };
      attachDragListeners();
    },
    [attachDragListeners, move, toggleMaximize, win.geometry, win.id, win.restoreGeometry],
  );

  /** 最新几何 / id / 视口：拖动回调里读 ref，避免因闭包拿到旧值。 */
  const windowIdRef = useRef(win.id);
  windowIdRef.current = win.id;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  /** 焦点进入窗口时激活它：键盘 Tab 到另一个窗口，也该把它提到最前。 */
  const handleFocusCapture = useCallback((): void => {
    if (!active) activate(win.id);
  }, [activate, active, win.id]);

  const geometry = win.geometry;

  return (
    <section
      ref={nodeRef}
      className={styles.window}
      data-active={active ? 'true' : 'false'}
      data-maximized={win.maximized ? 'true' : 'false'}
      data-window-id={win.id}
      role="dialog"
      aria-modal="false"
      aria-label={win.title}
      style={{
        left: `${geometry.x}px`,
        top: `${geometry.y}px`,
        width: `${geometry.width}px`,
        height: `${geometry.height}px`,
        zIndex: win.z,
      }}
      onPointerDown={() => activate(win.id)}
      onFocusCapture={handleFocusCapture}
    >
      <header
        className={chrome === 'bare' ? styles.titleBarBare : styles.titleBar}
        onPointerDown={(event) => begin('move', event)}
        // 双击标题栏 = 最大化 / 还原，桌面系统的通用手势
        onDoubleClick={() => toggleMaximize(win.id, viewport)}
      >
        {chrome !== 'bare' && iconPath !== undefined ? (
          <span className={styles.icon} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d={iconPath} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        ) : null}
        {chrome !== 'bare' ? <h2 className={styles.title}>{win.title}</h2> : null}
        {leadingActions !== undefined ? (
          <div className={styles.leadingActions} data-window-slot="leading">
            {leadingActions}
          </div>
        ) : null}
        <div className={styles.titleBarSpacer} />
        {actions !== undefined ? (
          <div className={styles.actions} data-window-slot="trailing">
            {actions}
          </div>
        ) : null}
        <div className={styles.controls} data-window-slot="controls">
          <button
            type="button"
            className={styles.control}
            onClick={() => minimize(win.id, true)}
            aria-label={`最小化「${win.title}」`}
            title="最小化"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M5 12h14" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className={styles.control}
            onClick={() => toggleMaximize(win.id, viewport)}
            aria-label={win.maximized ? `还原「${win.title}」` : `最大化「${win.title}」`}
            title={win.maximized ? '还原' : '最大化'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              {win.maximized ? (
                <path d="M8 8V5h11v11h-3M5 8h11v11H5z" strokeLinejoin="round" />
              ) : (
                <rect x="5" y="5" width="14" height="14" rx="1.5" />
              )}
            </svg>
          </button>
          <button
            type="button"
            className={`${styles.control} ${styles.controlClose}`}
            onClick={() => close(win.id)}
            aria-label={`关闭「${win.title}」`}
            title="关闭"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      <div className={styles.body} data-windowized="true" data-bare={bare ? 'true' : undefined}>
        {children}
      </div>

      {/* 八向缩放把手。最大化时全部隐藏：此时几何由舞台决定，拖不动。
          放在最后渲染，保证它们盖在内容之上。 */}
      {win.maximized
        ? null
        : (['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((edge) => (
            <span
              key={edge}
              className={`${styles.handle} ${styles[`handle_${edge}`]}`}
              onPointerDown={(event) => begin(edge, event)}
              aria-hidden="true"
            />
          ))}
    </section>
  );
}

/** 供调用方统一捕获窗口级错误文案。 */
export { readErrorMessage };
