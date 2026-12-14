/**
 * 应用窗口状态（桌面窗口化）。
 *
 * ═══ 职责边界 ═══
 * 「打开了哪个应用」仍然由 URL 决定（沿用 `docs/05-desktop/01` §6.1 的裁决，
 * 刷新可回到原应用、可分享、浏览器前进后退等价于返回）。
 * 本 store 只管 URL 表达不了的东西：
 *   - 窗口几何（位置 / 尺寸）
 *   - z-order（谁在最前）
 *   - 最小化与最大化
 *
 * 因此这里的 `id` 是「窗口实例 id」，不是面板项 id，也不是路由字符串。
 * 一个路由对应一个窗口实例（key = 路由族），多开同一应用不在第一版范围。
 *
 * ═══ 为什么不放组件 state ═══
 * 窗口层要同时被这些地方读写：标题栏拖动、Dock 运行点、启动菜单的「切到该窗口」、
 * 关闭时的清理。放在某个组件的 state 里，其它三处都要靠 props 传，任意两处对不上
 * 就会出现「Dock 显示在运行、桌面却找不到窗口」。
 *
 * ═══ 最小化与几何的关系 ═══
 * 最小化不改变 geometry：还原时必须回到原位原尺寸。它只把窗口标成不可见，
 * 并从激活候选里排除。`
 */
import { create } from 'zustand';

/** 窗口几何（相对桌面舞台的左上角与尺寸，px）。 */
export interface WindowGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 窗口实例。 */
export interface AppWindow {
  /** 稳定 id，等于应用 key（`compose` / `find` / `letter-detail` / `sent`）。 */
  id: string;
  /** 标题栏文案，可随路由变化（查信命中后变「信件详情」）。 */
  title: string;
  geometry: WindowGeometry;
  /** 层叠序号，越大越靠前。 */
  z: number;
  minimized: boolean;
  maximized: boolean;
  /** 最大化之前的几何，还原时恢复。 */
  restoreGeometry?: WindowGeometry;
}

/** 打开窗口时的初始参数。 */
export interface OpenWindowInput {
  id: string;
  title: string;
  /** 期望几何；不传则由 {@link nextGeometry} 按已打开窗口数错位摆放。 */
  geometry?: WindowGeometry;
}

export interface WindowState {
  windows: Record<string, AppWindow>;
  /** 当前激活窗口 id；没有窗口或全部最小化时为 null。 */
  activeId: string | null;
  /** 下一个可用 z 值，单调递增。 */
  nextZ: number;

  open: (input: OpenWindowInput, viewport: { width: number; height: number }) => void;
  close: (id: string) => void;
  activate: (id: string) => void;
  setTitle: (id: string, title: string) => void;
  minimize: (id: string, minimized: boolean) => void;
  toggleMaximize: (id: string, viewport: { width: number; height: number }) => void;
  move: (id: string, geometry: Partial<WindowGeometry>) => void;
  /** 清空全部窗口（切到桌面根路由时用）。 */
  closeAll: () => void;
  /** 把激活窗口换成 z 最大的可见窗口；没有可见窗口时置 null。 */
  settleFocus: () => void;
}

/** 窗口最小尺寸：再小就放不下标题栏三个按钮与一行正文。 */
export const MIN_WINDOW_WIDTH = 480;
export const MIN_WINDOW_HEIGHT = 320;

/**
 * 窗口相对舞台的内边距（px）。
 *
 * 与 CSS 里 `.windowLayer { padding }` 保持一致：几何计算用同一份值，
 * 否则「错位摆放」会随着打开数量增加逐步跑出边界。
 */
export const WINDOW_LAYER_PADDING = 32;

/**
 * 竖栏占用的左侧留白（px）：竖栏宽 76 + 两端内缩 16 + 一圈间距。
 *
 * 窗口若从这里起算，默认居中时会压在竖栏上。竖栏层级在窗口之上
 * （它是最小化窗口的归位入口），因此被压住的不是竖栏而是窗口的水滴角 ——
 * 用户看到的是「窗口左边缘缺一块」。让可用区从竖栏右侧开始即可。
 */
export const WINDOW_INSET_LEFT = 76 + 16 * 2 + 8;

/** 错位摆放的步长（px）：每开一个窗口向右下挪一点，像真实的叠窗。 */
const CASCADE_STEP = 28;

/** 无窗口时第一次打开的默认尺寸比例（相对舞台）。 */
const DEFAULT_RATIO_W = 0.78;
const DEFAULT_RATIO_H = 0.84;

/**
 * 计算下一个窗口的默认几何。
 *
 * 用「已打开窗口数 × 步长」做错位，而不是随机：随机会让同一操作产生不同结果，
 * 难以用测试断言，也让用户每次都要重新找窗口。
 */
export function nextGeometry(
  viewport: { width: number; height: number },
  openCount: number,
): WindowGeometry {
  const leftLimit = WINDOW_INSET_LEFT + WINDOW_LAYER_PADDING;
  const availW = Math.max(MIN_WINDOW_WIDTH, viewport.width - leftLimit - WINDOW_LAYER_PADDING);
  const availH = Math.max(MIN_WINDOW_HEIGHT, viewport.height - WINDOW_LAYER_PADDING * 2);
  const width = Math.round(Math.max(MIN_WINDOW_WIDTH, availW * DEFAULT_RATIO_W));
  const height = Math.round(Math.max(MIN_WINDOW_HEIGHT, availH * DEFAULT_RATIO_H));
  const offset = (openCount % 6) * CASCADE_STEP;
  // 居中对齐后再错位；错位后若越界则回退到居中
  const baseX = Math.round(leftLimit + (availW - width) / 2);
  const baseY = Math.round((availH - height) / 2);
  const x = Math.min(Math.max(leftLimit, baseX + offset), viewport.width - width - WINDOW_LAYER_PADDING);
  const y = Math.min(Math.max(WINDOW_LAYER_PADDING, baseY + offset), viewport.height - height - WINDOW_LAYER_PADDING);
  return { x, y, width, height };
}

/** 把所有窗口的焦点收正：activeId 必须指向存在的、未最小化的最大 z 窗口。 */
function settle(windows: Record<string, AppWindow>, activeId: string | null): string | null {
  if (activeId !== null) {
    const current = windows[activeId];
    if (current !== undefined && !current.minimized) return activeId;
  }
  let best: AppWindow | null = null;
  for (const win of Object.values(windows)) {
    if (win.minimized) continue;
    if (best === null || win.z > best.z) best = win;
  }
  return best === null ? null : best.id;
}

export const useWindowStore = create<WindowState>((set, get) => ({
  windows: {},
  activeId: null,
  nextZ: 1,

  open: (input, viewport) => {
    set((state) => {
      const existing = state.windows[input.id];
      const z = state.nextZ;
      if (existing !== undefined) {
        // 已打开：只更新标题、置顶、取消最小化，保留用户调过的几何
        return {
          windows: { ...state.windows, [input.id]: { ...existing, title: input.title, z, minimized: false } },
          activeId: input.id,
          nextZ: z + 1,
        };
      }
      const geometry = input.geometry ?? nextGeometry(viewport, Object.keys(state.windows).length);
      return {
        windows: {
          ...state.windows,
          [input.id]: {
            id: input.id,
            title: input.title,
            geometry,
            z,
            minimized: false,
            maximized: false,
          },
        },
        activeId: input.id,
        nextZ: z + 1,
      };
    });
  },

  close: (id) => {
    set((state) => {
      const { [id]: removed, ...rest } = state.windows;
      void removed;
      return { windows: rest, activeId: settle(rest, state.activeId === id ? null : state.activeId) };
    });
  },

  activate: (id) => {
    set((state) => {
      const target = state.windows[id];
      if (target === undefined) return state;
      const z = state.nextZ;
      return {
        windows: { ...state.windows, [id]: { ...target, z, minimized: false } },
        activeId: id,
        nextZ: z + 1,
      };
    });
  },

  setTitle: (id, title) => {
    set((state) => {
      const target = state.windows[id];
      if (target === undefined || target.title === title) return state;
      return { windows: { ...state.windows, [id]: { ...target, title } } };
    });
  },

  minimize: (id, minimized) => {
    set((state) => {
      const target = state.windows[id];
      if (target === undefined || target.minimized === minimized) return state;
      const windows = { ...state.windows, [id]: { ...target, minimized } };
      return {
        windows,
        // 最小化当前激活窗口后焦点必须挪到下一个，否则「激活态」指向一个看不见的窗口
        activeId: minimized && state.activeId === id
          ? settle(windows, null)
          : minimized
            ? state.activeId
            : id,
      };
    });
  },

  toggleMaximize: (id, viewport) => {
    set((state) => {
      const target = state.windows[id];
      if (target === undefined) return state;
      const z = state.nextZ;
      if (!target.maximized) {
        const maximized: WindowGeometry = {
          x: WINDOW_LAYER_PADDING,
          y: WINDOW_LAYER_PADDING,
          width: Math.max(MIN_WINDOW_WIDTH, viewport.width - WINDOW_LAYER_PADDING * 2),
          height: Math.max(MIN_WINDOW_HEIGHT, viewport.height - WINDOW_LAYER_PADDING * 2),
        };
        return {
          windows: {
            ...state.windows,
            [id]: { ...target, maximized: true, geometry: maximized, restoreGeometry: target.geometry, z },
          },
          activeId: id,
          nextZ: z + 1,
        };
      }
      return {
        windows: {
          ...state.windows,
          [id]: {
            ...target,
            maximized: false,
            geometry: target.restoreGeometry ?? target.geometry,
            restoreGeometry: undefined,
            z,
          },
        },
        activeId: id,
        nextZ: z + 1,
      };
    });
  },

  move: (id, geometry) => {
    set((state) => {
      const target = state.windows[id];
      if (target === undefined) return state;
      const next: WindowGeometry = {
        x: geometry.x ?? target.geometry.x,
        y: geometry.y ?? target.geometry.y,
        width: Math.max(MIN_WINDOW_WIDTH, geometry.width ?? target.geometry.width),
        height: Math.max(MIN_WINDOW_HEIGHT, geometry.height ?? target.geometry.height),
      };
      const cur = target.geometry;
      if (cur.x === next.x && cur.y === next.y && cur.width === next.width && cur.height === next.height) {
        return state;
      }
      return { windows: { ...state.windows, [id]: { ...target, geometry: next } } };
    });
  },

  closeAll: () => set({ windows: {}, activeId: null }),

  settleFocus: () => {
    const state = get();
    const next = settle(state.windows, state.activeId);
    if (next !== state.activeId) set({ activeId: next });
  },
}));

/** 当前可见窗口列表，按 z 升序（低 → 高，渲染顺序即层叠顺序）。 */
export function visibleWindows(windows: Record<string, AppWindow>): AppWindow[] {
  return Object.values(windows)
    .filter((win) => !win.minimized)
    .sort((a, b) => a.z - b.z);
}
