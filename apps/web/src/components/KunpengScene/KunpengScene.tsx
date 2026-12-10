/**
 * 首页主体：鲲鹏点阵动画。
 *
 * 结构极简，全部视觉由 canvas 承担：
 * ```
 * <div class="stage">   占满可视区的舞台，负责尺寸与主题变量
 *   <canvas />          点阵画面
 * </div>
 * ```
 *
 * 三条硬约束：
 * 1. **只播一轮**：`player` 到达终态后停止调度，画面保持定格，不循环、不回退；
 * 2. **必须播**：没有任何「关闭动画」的入口，系统要求减少动态时只降档不取消；
 * 3. **舞台只放动画**：标题、按钮、文案全部由外部通过 `overlay` 注入，
 *    不传则画面是纯粹的全屏动画。
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { createLayout } from './engine/layout';
import { readPalette, type ScenePalette } from './engine/renderer';
import { SCENE_DURATION_MS } from './engine/timeline';
import type { SceneLayout } from './engine/types';
import { createScenePlayer, type ScenePlayer } from './player';
import {
  clearLegacyMotionPreference,
  intensityFor,
  observeReducedMotion,
  prefersReducedMotion,
  resolveMotionMode,
  timeScaleFor,
  type MotionMode,
} from './motion';
import styles from './KunpengScene.module.css';

/** 组件属性。 */
export interface KunpengSceneProps {
  /**
   * 终态叠加内容（标题、按钮、文案）。
   *
   * 本轮首页不传该属性，因此舞台只负责动画；后续要加文案时
   * 从外部注入即可，动画组件本身不需要改。
   */
  overlay?: ReactNode;
}

/**
 * 读取宿主的尺寸并构造布局。
 *
 * 用 `getBoundingClientRect` 而不是 `innerWidth`：舞台被外层容器约束，
 * 视口宽度不等于画布宽度。
 */
function measureLayout(host: HTMLElement | null): SceneLayout {
  if (host === null) return createLayout(1, 1);
  const rect = host.getBoundingClientRect();
  return createLayout(rect.width, rect.height);
}

/**
 * 读取 `?t=` 调试参数（毫秒）。
 *
 * 只用于美术比对：把动画定位到指定时刻，不必反复等整段播放。
 * 不带该参数时行为完全一致，因此保留而不另开调试页。
 */
function readSeekParam(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('t');
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, Math.min(SCENE_DURATION_MS, value)) : null;
}

/** 渲染首页动画。 */
export function KunpengScene({ overlay }: KunpengSceneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<ScenePlayer | null>(null);
  const layoutRef = useRef<SceneLayout>(createLayout(1, 1));
  const paletteRef = useRef<ScenePalette | null>(null);

  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());
  const [done, setDone] = useState(false);

  const mode = resolveMotionMode(reduced);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // 播放器只创建一次：尺寸与主题变化走 redraw，不重建实例，
  // 否则每次 resize 都会丢掉播放进度。
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (canvas === null || host === null) return;

    // 清掉上一版留下的「永久静止」标记，否则老用户进来只会看到一帧定格。
    clearLegacyMotionPreference();

    layoutRef.current = measureLayout(host);
    paletteRef.current = readPalette(host);

    const player = createScenePlayer({
      canvas,
      layout: () => layoutRef.current,
      palette: () => paletteRef.current ?? readPalette(host),
      timeScale: () => timeScaleFor(modeRef.current),
      intensity: () => intensityFor(modeRef.current),
      onDone: () => setDone(true),
    });
    playerRef.current = player;

    const seek = readSeekParam();
    if (seek !== null) {
      // 调试定位：只画一帧，不启动循环。
      player.seek(seek);
      setDone(seek >= SCENE_DURATION_MS);
    } else {
      player.start();
    }

    const onResize = (): void => {
      layoutRef.current = measureLayout(host);
      player.redraw();
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
    observer?.observe(host);
    window.addEventListener('resize', onResize);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
      player.dispose();
      playerRef.current = null;
    };
  }, []);

  // 主题切换：重读 CSS 变量后重绘当前帧，不重启动画。
  useEffect(() => {
    const root = document.documentElement;
    const host = hostRef.current;
    const observer = new MutationObserver(() => {
      paletteRef.current = readPalette(host ?? root);
      playerRef.current?.redraw();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  // 系统「减少动态效果」变化时重新判定档位，不中断当前播放。
  useEffect(() => observeReducedMotion(setReduced), []);

  return (
    <div className={styles.stage} ref={hostRef} data-done={done ? 'true' : 'false'}>
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      {done && overlay !== undefined ? <div className={styles.overlay}>{overlay}</div> : null}
    </div>
  );
}

/** 供测试与文档引用：整段动画时长。 */
export const SCENE_LENGTH_MS = SCENE_DURATION_MS;
