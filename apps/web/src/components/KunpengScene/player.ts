/**
 * 播放循环：把 `buildFrame` 与 `renderScene` 串起来，只播一轮。
 *
 * 关键约定：
 * - 时间基准是 `performance.now()`，不是帧计数，所以即使中间丢帧，
 *   进度也不会漂移；
 * - 到达 `SCENE_DURATION_MS` 时**直接画终态帧并停止调度**，
 *   不是「再跑一帧碰巧结束」，因此定格位置是确定值；
 * - 卸载时取消所有调度，React 严格模式下重复挂载也安全。
 *
 * 为什么同时用 `requestAnimationFrame` 与 `setTimeout` 两套调度：
 * rAF 在部分环境下会被严重节流甚至完全不触发 —— 后台标签页、
 * 省电模式、关闭硬件加速的虚拟机、远程桌面、部分内嵌浏览器。
 * 一旦 rAF 不触发，只靠它的循环会永久停在第一帧，
 * 表现就是「页面有画面但一动不动」。这里让两条调度互为兜底：
 * 谁先触发谁画这一帧，并取消另一条，因此既平滑又不会卡死。
 */
import { buildFrame, SCENE_DURATION_MS } from './engine/timeline';
import { renderScene, type ScenePalette, type RenderTarget } from './engine/renderer';
import type { SceneLayout } from './engine/types';

/** 播放器句柄。 */
export interface ScenePlayer {
  /** 从头开始播放。正在播放时调用无副作用。 */
  start: () => void;
  /** 停止并清空画布。 */
  stop: () => void;
  /** 重新渲染当前帧（尺寸或主题变化时用）。 */
  redraw: () => void;
  /** 释放全部资源。 */
  dispose: () => void;
  /** 当前是否在播放。 */
  isPlaying: () => boolean;
  /** 是否已经播完并定格。 */
  isDone: () => boolean;
  /** 跳到指定进度（毫秒），用于调试与测试。 */
  seek: (elapsedMs: number) => void;
}

/** 创建播放器的参数。 */
export interface PlayerOptions {
  /** 画布元素。 */
  canvas: HTMLCanvasElement;
  /** 取当前布局。 */
  layout: () => SceneLayout;
  /** 取当前调色板。 */
  palette: () => ScenePalette;
  /** 时间倍率（calm 档放慢）。 */
  timeScale: () => number;
  /** 幅度倍率（calm 档压低炸散与光晕）。 */
  intensity: () => number;
  /** 每帧回调，用于推进终态 UI。 */
  onFrame?: (elapsedMs: number, done: boolean) => void;
  /** 播完时回调一次。 */
  onDone?: () => void;
}

/** 兜底调度的目标帧间隔（毫秒），约 30fps，够用且省电。 */
const FALLBACK_INTERVAL_MS = 33;

/**
 * 取 2D 上下文。
 *
 * jsdom 等环境没有 Canvas 实现，`getContext` 可能返回 null 或直接抛错；
 * 两种情况都当作「没有画布」处理，播放器退化为空操作，
 * 页面结构与终态文字仍然可用。
 */
function get2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

/**
 * 创建播放器。
 *
 * 画布的物理像素与 CSS 像素分开处理：`devicePixelRatio` 封顶 2，
 * 高分屏下不至于每帧光栅化几千万像素。
 */
export function createScenePlayer(options: PlayerOptions): ScenePlayer {
  const { canvas } = options;
  const context = get2dContext(canvas);
  let raf = 0;
  let timer = 0;
  let startedAt = 0;
  let elapsed = 0;
  let playing = false;
  let done = false;
  let disposed = false;

  const resizeCanvas = (): void => {
    const layout = options.layout();
    const dpr = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(layout.width * dpr));
    const pixelHeight = Math.max(1, Math.round(layout.height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    if (context !== null) context.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const paint = (elapsedMs: number): void => {
    if (context === null) return;
    const layout = options.layout();
    const target: RenderTarget = {
      ctx: context,
      width: layout.width,
      height: layout.height,
      palette: options.palette(),
    };
    renderScene(target, buildFrame(elapsedMs, layout, options.intensity()), layout);
    // 调试读数：把当前进度写到 DOM，便于在不打开 DevTools 的环境里
    // 确认「循环是否真的在推进」。不影响渲染，也不进入无障碍树。
    canvas.dataset.elapsed = String(Math.round(elapsedMs));
  };

  /** 取消两条调度。 */
  const cancel = (): void => {
    if (raf !== 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    if (timer !== 0) {
      clearTimeout(timer);
      timer = 0;
    }
  };

  /** 安排下一帧：rAF 与定时器同时挂，先到者生效。 */
  const schedule = (): void => {
    if (disposed || !playing) return;
    cancel();
    raf = requestAnimationFrame(tick);
    timer = setTimeout(() => tick(performance.now()), FALLBACK_INTERVAL_MS) as unknown as number;
  };

  const settle = (): void => {
    // 定格：直接画终态帧，并停止后续调度。
    playing = false;
    done = true;
    elapsed = SCENE_DURATION_MS;
    cancel();
    paint(SCENE_DURATION_MS);
    options.onFrame?.(SCENE_DURATION_MS, true);
    options.onDone?.();
  };

  function tick(now: number): void {
    if (disposed || !playing) return;
    // 每次触发都先把两条调度都取消，再决定是否重新排期。
    cancel();
    const scale = Math.max(0.01, options.timeScale());
    elapsed = (now - startedAt) / scale;
    if (elapsed >= SCENE_DURATION_MS) {
      settle();
      return;
    }
    paint(elapsed);
    options.onFrame?.(elapsed, false);
    schedule();
  }

  const start = (): void => {
    if (disposed || playing) return;
    resizeCanvas();
    elapsed = 0;
    done = false;
    startedAt = performance.now();
    playing = true;
    schedule();
  };

  const stop = (): void => {
    cancel();
    playing = false;
    if (context !== null) {
      const layout = options.layout();
      context.clearRect(0, 0, layout.width, layout.height);
    }
  };

  const redraw = (): void => {
    resizeCanvas();
    paint(elapsed);
  };

  const dispose = (): void => {
    disposed = true;
    stop();
  };

  return {
    start,
    stop,
    redraw,
    dispose,
    isPlaying: () => playing,
    isDone: () => done,
    seek: (elapsedMs: number) => {
      elapsed = Math.max(0, Math.min(SCENE_DURATION_MS, elapsedMs));
      done = elapsed >= SCENE_DURATION_MS;
      if (playing) startedAt = performance.now() - elapsed * Math.max(0.01, options.timeScale());
      paint(elapsed);
    },
  };
}
