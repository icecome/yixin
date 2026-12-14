/**
 * WindowRouteOutlet：把当前路由的内容渲染进对应窗口。
 *
 * ═══ 为什么需要这层间接 ═══
 * 窗口层给每个窗口一块内容槽，但「当前路由渲染什么」只有 router 知道。
 * 这个组件从 `useLocation()` 取 pathname，判定它属于哪个窗口：
 *   - 属于当前窗口 → 渲染 `<Outlet />`（真实页面组件）
 *   - 不属于 → 渲染 `null`（该窗口是后台窗口，内容保持上一次的 DOM？
 *     不，第一版直接不渲染：多窗口并存时后台窗口的内容仍要可恢复，
 *     因此进度记在 URL 上，切回来时由路由重放）
 *
 * ═══ 后台窗口的内容怎么办 ═══
 * 第一版只在「活动窗口」里渲染真实页面，后台窗口显示占位说明。
 * 这样做的代价是切窗口会重新挂载页面（写信草稿在 localStorage，
 * 不会丢；滚动位置会丢）。收益是内存与状态一致：不会出现两个页面
 * 同时订阅同一路由参数、互相覆盖的情况。
 * 「后台窗口保活」记入后续项，不在本步实现。
 */
import { useLocation } from 'react-router-dom';
import { Outlet } from 'react-router-dom';

import { windowForPath } from '../../features/desktop/window-route';

export interface WindowRouteOutletProps {
  /** 该窗口的 id（= 应用 key）。 */
  windowId: string;
}

/**
 * 按窗口 id 决定是否渲染当前路由。
 *
 * @param props 见 {@link WindowRouteOutletProps}。
 */
export function WindowRouteOutlet({ windowId }: WindowRouteOutletProps) {
  const { pathname } = useLocation();
  const route = windowForPath(pathname);

  if (route === null || route.id !== windowId) {
    /*
     * 后台窗口：保留一个可读的占位，而不是留白。
     * 留白会让用户以为窗口坏了；文案只说明「这不是当前页」，
     * 真正的入口是点窗口标题栏或 Dock 切回来。
     */
    return (
      <div
        style={{
          display: 'grid',
          placeItems: 'center',
          height: '100%',
          color: 'var(--text-secondary)',
          fontSize: 'var(--font-size-sm)',
        }}
        data-window-inactive
      >
        该应用在后台，点击窗口或 Dock 切回
      </div>
    );
  }

  return <Outlet />;
}
