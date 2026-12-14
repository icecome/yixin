/**
 * 窗口状态与路由投影的单元测试。
 *
 * 这两个模块是窗口化的地基，且都是纯逻辑（不依赖 DOM 布局），
 * 因此这里用真实断言覆盖不变量，而不是「能渲染」这类弱断言。
 */
import { describe, expect, it, beforeEach } from 'vitest';

import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  nextGeometry,
  useWindowStore,
  visibleWindows,
  WINDOW_LAYER_PADDING,
} from '../window-store';
import { activeAppForPath, isLegacyPath, windowForPath } from '../window-route';

const VIEWPORT = { width: 1440, height: 900 };

describe('window-route 路由投影', () => {
  it('写信族：/compose 与 /sent/:no 归同一个窗口', () => {
    expect(windowForPath('/compose')).toEqual({ id: 'compose', title: '写信' });
    expect(windowForPath('/sent/YX-20261210-A7K9')).toEqual({ id: 'compose', title: '已寄出' });
  });

  it('查信族：/find 与 /letter/:no 归同一个窗口，标题随路由变', () => {
    expect(windowForPath('/find')).toEqual({ id: 'find', title: '查信' });
    expect(windowForPath('/letter/YX-20261210-A7K9')).toEqual({ id: 'find', title: '信件详情' });
  });

  it('桌面根与未知路由不打开窗口', () => {
    expect(windowForPath('/')).toBeNull();
    expect(windowForPath('/login')).toBeNull();
    expect(windowForPath('/nowhere')).toBeNull();
  });

  it('尾部斜杠与重复斜杠不影响匹配', () => {
    expect(windowForPath('/compose/')?.id).toBe('compose');
    expect(windowForPath('/find///')?.id).toBe('find');
  });

  it('旧状态机路由标记为 legacy，不进窗口', () => {
    expect(isLegacyPath('/letters/l_1')).toBe(true);
    expect(isLegacyPath('/letters/l_1/edit')).toBe(true);
    expect(isLegacyPath('/seal/l_1')).toBe(true);
    expect(isLegacyPath('/compose')).toBe(false);
  });

  it('activeAppForPath 与 windowForPath 口径一致', () => {
    expect(activeAppForPath('/find')).toBe('find');
    expect(activeAppForPath('/')).toBeNull();
  });
});

describe('window-store 默认几何', () => {
  it('第一个窗口居中，且在舞台内', () => {
    const geo = nextGeometry(VIEWPORT, 0);
    expect(geo.width).toBeGreaterThanOrEqual(MIN_WINDOW_WIDTH);
    expect(geo.height).toBeGreaterThanOrEqual(MIN_WINDOW_HEIGHT);
    expect(geo.x).toBeGreaterThanOrEqual(WINDOW_LAYER_PADDING);
    expect(geo.y).toBeGreaterThanOrEqual(WINDOW_LAYER_PADDING);
    expect(geo.x + geo.width).toBeLessThanOrEqual(VIEWPORT.width - WINDOW_LAYER_PADDING);
    expect(geo.y + geo.height).toBeLessThanOrEqual(VIEWPORT.height - WINDOW_LAYER_PADDING);
  });

  it('后续窗口错位摆放且仍在舞台内', () => {
    const first = nextGeometry(VIEWPORT, 0);
    const second = nextGeometry(VIEWPORT, 1);
    expect(second.x).toBeGreaterThanOrEqual(first.x);
    expect(second.y).toBeGreaterThanOrEqual(first.y);
    expect(second.x + second.width).toBeLessThanOrEqual(VIEWPORT.width - WINDOW_LAYER_PADDING);
    expect(second.y + second.height).toBeLessThanOrEqual(VIEWPORT.height - WINDOW_LAYER_PADDING);
  });

  it('极小视口仍给出不小于最小尺寸的窗口', () => {
    const geo = nextGeometry({ width: 320, height: 220 }, 0);
    expect(geo.width).toBeGreaterThanOrEqual(MIN_WINDOW_WIDTH);
    expect(geo.height).toBeGreaterThanOrEqual(MIN_WINDOW_HEIGHT);
  });
});

describe('window-store 状态不变量', () => {
  beforeEach(() => {
    useWindowStore.getState().closeAll();
  });

  const open = (id: string, title = id): void => {
    useWindowStore.getState().open({ id, title }, VIEWPORT);
  };

  it('打开即激活，z 单调递增', () => {
    open('compose');
    open('find');
    const { windows, activeId } = useWindowStore.getState();
    expect(activeId).toBe('find');
    expect(windows.find.z).toBeGreaterThan(windows.compose.z);
  });

  it('重复打开同一窗口：不新增实例，只置顶并取消最小化', () => {
    open('compose');
    const before = Object.keys(useWindowStore.getState().windows).length;
    useWindowStore.getState().minimize('compose', true);
    open('compose', '写信');
    const state = useWindowStore.getState();
    expect(Object.keys(state.windows).length).toBe(before);
    expect(state.windows.compose.minimized).toBe(false);
    expect(state.activeId).toBe('compose');
  });

  it('最小化激活窗口后焦点挪到下一个可见窗口', () => {
    open('compose');
    open('find');
    useWindowStore.getState().minimize('find', true);
    expect(useWindowStore.getState().activeId).toBe('compose');
    expect(visibleWindows(useWindowStore.getState().windows).map((w) => w.id)).toEqual(['compose']);
  });

  it('全部最小化时 activeId 为 null', () => {
    open('compose');
    useWindowStore.getState().minimize('compose', true);
    expect(useWindowStore.getState().activeId).toBeNull();
  });

  it('关闭窗口后焦点回到 z 最大的可见窗口', () => {
    open('compose');
    open('find');
    open('inbox');
    useWindowStore.getState().close('inbox');
    expect(useWindowStore.getState().activeId).toBe('find');
    useWindowStore.getState().close('find');
    expect(useWindowStore.getState().activeId).toBe('compose');
    useWindowStore.getState().close('compose');
    expect(useWindowStore.getState().activeId).toBeNull();
  });

  it('最大化后几何等于舞台内框，还原回到原几何', () => {
    open('compose');
    const original = useWindowStore.getState().windows.compose.geometry;
    useWindowStore.getState().toggleMaximize('compose', VIEWPORT);
    const max = useWindowStore.getState().windows.compose;
    expect(max.maximized).toBe(true);
    expect(max.geometry.width).toBe(VIEWPORT.width - WINDOW_LAYER_PADDING * 2);
    expect(max.geometry.height).toBe(VIEWPORT.height - WINDOW_LAYER_PADDING * 2);
    useWindowStore.getState().toggleMaximize('compose', VIEWPORT);
    const restored = useWindowStore.getState().windows.compose;
    expect(restored.maximized).toBe(false);
    expect(restored.geometry).toEqual(original);
  });

  it('move 受最小尺寸约束，不产生负宽高', () => {
    open('compose');
    useWindowStore.getState().move('compose', { width: 10, height: 10, x: -50, y: -50 });
    const geo = useWindowStore.getState().windows.compose.geometry;
    expect(geo.width).toBe(MIN_WINDOW_WIDTH);
    expect(geo.height).toBe(MIN_WINDOW_HEIGHT);
    expect(geo.x).toBe(-50);
  });

  it('setTitle 幂等：同值不触发新对象', () => {
    open('find', '查信');
    const before = useWindowStore.getState().windows.find;
    useWindowStore.getState().setTitle('find', '查信');
    expect(useWindowStore.getState().windows.find).toBe(before);
  });
});
