/**
 * 桌面 UI 瞬时态。
 *
 * 只放「刷新后丢失也无所谓」的状态：菜单开合、焦点位置、最近启动的图标。
 * 「打开了哪个应用」不在这里 —— 那是 URL 的职责，见 App.tsx 的路由分发。
 * 面板业务数据也不在这里 —— 那是 react-query 的职责，见 panel-api.ts。
 */
import { create } from 'zustand';

export interface DesktopState {
  /** 启动菜单是否展开。 */
  menuOpen: boolean;
  /** 最近一次启动的图标 id（`builtin:<key>` 或 `link:<id>`），返回桌面时用它归位焦点。 */
  lastLaunchId: string | null;
  /** 当前聚焦的图标 id，roving tabindex 用。 */
  focusedId: string | null;
  /** 当前网格列数，由 useGridColumns 从计算样式读出，键盘上下移动靠它换算行偏移。 */
  columnCount: number;
  /** 桌面当前页（分页时使用），本期恒为 0，字段先留以稳定接口。 */
  currentPage: number;

  openMenu: () => void;
  closeMenu: () => void;
  toggleMenu: () => void;
  /** 启动某个图标时调用，记下 id 供返回时归位。 */
  setLastLaunch: (id: string) => void;
  setFocused: (id: string | null) => void;
  setColumnCount: (count: number) => void;
  setCurrentPage: (page: number) => void;
  /** 返回桌面时清空瞬时态（保留 lastLaunchId 直到焦点归位完成）。 */
  resetTransient: () => void;
}

export const useDesktopStore = create<DesktopState>((set) => ({
  menuOpen: false,
  lastLaunchId: null,
  focusedId: null,
  columnCount: 1,
  currentPage: 0,

  openMenu: () => set({ menuOpen: true }),
  closeMenu: () => set({ menuOpen: false }),
  toggleMenu: () => set((state) => ({ menuOpen: !state.menuOpen })),
  setLastLaunch: (id: string) => set({ lastLaunchId: id }),
  setFocused: (id: string | null) => set({ focusedId: id }),
  setColumnCount: (count: number) => set({ columnCount: count }),
  setCurrentPage: (page: number) => set({ currentPage: page }),
  resetTransient: () => set({ menuOpen: false, focusedId: null }),
}));
