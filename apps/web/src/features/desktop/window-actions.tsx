/**
 * 窗口标题栏动作通道。
 *
 * ═══ 为什么需要通道 ═══
 * 窗口标题栏由 `AppWindow` 渲染，而「写作 / 预览」这类动作属于页面内部状态
 * （`ComposePage` 的 `mode`）。两者之间隔了 `DesktopShell → WindowLayer →
 * WindowRouteOutlet → Outlet → ComposePage` 五层，用 props 逐层透传会让
 * 每一层都多一个只用于转发、不消费的参数。
 *
 * ═══ 为什么不用 context ═══
 * context 会要求把 Provider 挂在 `DesktopShell` 上、把页面改成消费者，
 * 等于把「谁提供动作」从页面移到壳层；而动作的实现就在页面里。
 * 这里用最小的事件通道：页面在挂载期间注册自己的动作，标题栏读取并渲染。
 * 卸载即注销，不会出现「窗口关了按钮还在」。
 *
 * ═══ 边界 ═══
 * 只传渲染用的 ReactNode 与一个置换函数，不传业务状态；
 * 通道不保存任何数据，因此刷新 / 重挂载时自动回到空集。
 */
import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

/** 标题栏里的两个动作槽位：左段（紧跟图标与标题，作用于左栏）与右段（与三键相邻）。 */
export type WindowActionSlot = 'leading' | 'trailing';

/** 单个窗口的动作描述。 */
export interface WindowActionDescriptor {
  /** 窗口 id（= 应用 key）。 */
  windowId: string;
  /**
   * 惰性渲染：标题栏在渲染时调用，返回要显示的节点。
   *
   * 用函数而不是现成节点，页面才能「注册一次、内容随内部 state 更新」。
   * 直接传节点会把注册依赖绑到页面的每个 state 上，注册与渲染互相触发，
   * 形成无限更新（实测 Maximum update depth exceeded）。
   */
  render: () => ReactNode;
  /**
   * 左段槽位（可选）：紧跟应用图标与标题，用于「作用于左侧栏」的控件
   * （如写信页的左栏折叠）。与右段分开，切换视图时右段按钮变长变短
   * 不会带动左段位置漂移。
   */
  renderLeading?: () => ReactNode;
}

type Listener = () => void;

const registry = new Map<string, WindowActionDescriptor>();
const listeners = new Set<Listener>();
/** 快照缓存：useSyncExternalStore 要求 getSnapshot 返回稳定引用。 */
let snapshot: WindowActionDescriptor[] = [];

function rebuild(): void {
  snapshot = Array.from(registry.values());
  for (const listener of listeners) listener();
}

/**
 * 注册窗口动作（页面挂载时调用）。
 *
 * @param descriptor 动作描述
 * @returns 注销函数；页面卸载时必须调用，否则会残留过期节点
 */
export function registerWindowAction(descriptor: WindowActionDescriptor): () => void {
  registry.set(descriptor.windowId, descriptor);
  rebuild();
  return () => {
    const current = registry.get(descriptor.windowId);
    // 只有「还是自己」时才删除：快速切换页面时后注册的会覆盖先注销的
    if (current === descriptor) {
      registry.delete(descriptor.windowId);
      rebuild();
    }
  };
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): WindowActionDescriptor[] {
  return snapshot;
}

/** 服务端 / 首帧快照：空数组是稳定引用，避免 SSR 与首帧不同造成撕裂。 */
const EMPTY: WindowActionDescriptor[] = [];
function getServerSnapshot(): WindowActionDescriptor[] {
  return EMPTY;
}

/** 读取全部已注册的窗口动作。 */
export function useWindowActions(): WindowActionDescriptor[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * 通知窗口层重新渲染：descriptor.render 是惰性的，页面内部 state 变化时
 * 注册表本身没变，订阅者不会收到通知；页面在 state 变化后调用本函数，
 * 标题栏才能拿到 render() 的最新节点（如「写作 / 预览」高亮）。
 */
export function notifyWindowActions(): void {
  // 以新的数组引用通知订阅者：useSyncExternalStore 才会重渲染窗口层
  snapshot = Array.from(registry.values());
  for (const listener of listeners) listener();
}

/** 测试用：清空通道（生产代码不调用）。 */
export function resetWindowActions(): void {
  registry.clear();
  rebuild();
}


/**
 * 标题栏是否真的在渲染这一窗口的动作。
 *
 * 必须由窗口层显式声明（claimWindowActionHost），不能看注册表：注册是页面
 * 挂载期就发生的全局状态，页面被直接渲染（单测、旧全屏路由）时没有标题栏
 * 承接，若据此隐藏页内那份，用户就看不到切换入口了。
 */
const hostCount = new Map<string, number>();
const hostListeners = new Set<Listener>();

function notifyHosts(): void {
  for (const listener of hostListeners) listener();
}

/**
 * 由窗口层调用：声明「我在为这个窗口渲染标题栏动作」。
 *
 * @param windowId 窗口 id
 * @returns 取消声明的函数（窗口卸载时必须调用）
 */
export function claimWindowActionHost(windowId: string): () => void {
  hostCount.set(windowId, (hostCount.get(windowId) ?? 0) + 1);
  notifyHosts();
  return () => {
    const next = (hostCount.get(windowId) ?? 1) - 1;
    if (next <= 0) hostCount.delete(windowId);
    else hostCount.set(windowId, next);
    notifyHosts();
  };
}

function subscribeHosts(listener: Listener): () => void {
  hostListeners.add(listener);
  return () => {
    hostListeners.delete(listener);
  };
}

function getHostSnapshot(): boolean {
  return false;
}

/** 读取「该窗口的动作是否已有真实标题栏承接」。 */
export function useWindowActionHosted(windowId: string): boolean {
  return useSyncExternalStore(
    subscribeHosts,
    () => hostCount.has(windowId),
    getHostSnapshot,
  );
}
