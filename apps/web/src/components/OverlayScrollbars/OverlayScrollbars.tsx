import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement, type RefObject } from 'react';

import styles from './OverlayScrollbars.module.css';

/** 滑块最短高度（px）：内容再长也给一个可抓的尺寸。 */
const MIN_THUMB = 28;
/** 滑块两端留白：贴着轨道上下缘各让 4px，不顶到圆角里。 */
const EDGE = 4;

interface Metrics {
  /** 轨道在宿主内的纵向位置与高度（px） */
  trackTop: number;
  trackHeight: number;
  /** 滑块高度（px） */
  thumbHeight: number;
  /** 滑块可移动的最大偏移（px） */
  maxOffset: number;
  /** 原滚动元素的 scrollTop */
  scrollTop: number;
  /** 原滚动元素可滚动距离；0 表示当前无需滚动条 */
  scrollMax: number;
}

const EMPTY: Metrics = {
  trackTop: 0,
  trackHeight: 0,
  thumbHeight: 0,
  maxOffset: 0,
  scrollTop: 0,
  scrollMax: 0,
};

function readMetrics(node: HTMLElement, host: HTMLElement): Metrics {
  const scrollMax = node.scrollHeight - node.clientHeight;
  if (scrollMax <= 0) return EMPTY;

  const nodeRect = node.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  // 滚动元素在宿主内实际可见的纵向区间：两者取交集。
  const visibleTop = Math.max(nodeRect.top, hostRect.top);
  const visibleBottom = Math.min(nodeRect.bottom, hostRect.bottom);
  const trackHeight = Math.max(0, Math.round(visibleBottom - visibleTop));
  if (trackHeight <= 0) return EMPTY;

  const trackTop = Math.round(visibleTop - hostRect.top);
  const usable = Math.max(0, trackHeight - EDGE * 2);
  const thumbHeight = Math.max(
    MIN_THUMB,
    Math.min(usable, Math.round((node.clientHeight / node.scrollHeight) * usable)),
  );
  const maxOffset = Math.max(0, usable - thumbHeight);
  return {
    trackTop,
    trackHeight,
    thumbHeight,
    maxOffset,
    scrollTop: node.scrollTop,
    scrollMax,
  };
}

function sameMetrics(a: Metrics, b: Metrics): boolean {
  return (
    a.trackTop === b.trackTop &&
    a.trackHeight === b.trackHeight &&
    a.thumbHeight === b.thumbHeight &&
    a.maxOffset === b.maxOffset &&
    a.scrollTop === b.scrollTop &&
    a.scrollMax === b.scrollMax
  );
}

export interface OverlayScrollbarsProps {
  /** 要接管滚动条的原生滚动元素（原生滚动条会被隐藏，滚动行为不变） */
  scrollRef: RefObject<HTMLElement | null>;
  /** 浮层挂载的宿主：通常是窗口内容区，滚动条贴着宿主的右缘 */
  hostRef: RefObject<HTMLElement | null>;
  /** 滚动条的无障碍名 */
  label?: string;
}

/**
 * OverlayScrollbars：挂在可滚动元素上的一根 3px 自绘滚动条。
 *
 * 原生滚动条（包括 `scrollbar-width: thin`）在 Windows / Chromium 上会占掉
 * 12–17px 的布局宽度，并贴着滚动元素自身的右缘——嵌套三层时滚动条停在编辑区
 * 而不是窗口边上。这里把滚动条改成绝对定位的浮层：滚动元素用
 * `scrollbar-width: none` / `::-webkit-scrollbar { display: none }` 隐藏原生滚动条，
 * 滚动仍由浏览器原生完成（滚轮、键盘、触摸板、焦点滚动照旧），浮层只负责
 * 「显示滑块 + 拖动时改 scrollTop」。
 */
export function OverlayScrollbars({ scrollRef, hostRef, label = '滚动条' }: OverlayScrollbarsProps) {
  const [metrics, setMetrics] = useState<Metrics>(EMPTY);
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(false);
  const dragRef = useRef<{ startY: number; startTop: number } | null>(null);
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  // 活动时显示，静止 1.5s 后淡出；鼠标悬在轨道上或拖动中保持可见
  const hideTimerRef = useRef<number | null>(null);
  const hoverRef = useRef(false);
  const bump = useCallback(() => {
    setVisible(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!hoverRef.current && dragRef.current === null) setVisible(false);
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const measure = useCallback(() => {
    bump();
    const node = scrollRef.current;
    const host = hostRef.current;
    if (node === null || host === null) {
      setMetrics((prev) => (prev.scrollMax === 0 && prev.trackHeight === 0 ? prev : EMPTY));
      return;
    }
    const next = readMetrics(node, host);
    setMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
  }, [scrollRef, hostRef]);

  useEffect(() => {
    const node = scrollRef.current;
    const host = hostRef.current;
    if (node === null || host === null) return;
    measure();
    const onScroll = () => measure();
    node.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(host);
    // 内容变化（输入、图片加载）不改变盒尺寸：MutationObserver 兜住子节点变动
    const mutation = new MutationObserver(measure);
    mutation.observe(node, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', measure);
    return () => {
      node.removeEventListener('scroll', onScroll);
      observer.disconnect();
      mutation.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [scrollRef, hostRef, measure]);

  const onThumbPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const node = scrollRef.current;
    if (node === null) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startY: event.clientY, startTop: node.scrollTop };
    setDragging(true);
  };

  const onThumbPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const node = scrollRef.current;
    const current = metricsRef.current;
    if (drag === null || node === null || current.maxOffset <= 0) return;
    const deltaY = event.clientY - drag.startY;
    node.scrollTop = drag.startTop + (deltaY / current.maxOffset) * current.scrollMax;
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current === null) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  // 轨道点击：点哪跳到哪（滑块中心对齐点击位置）
  const onTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const node = scrollRef.current;
    const current = metricsRef.current;
    if (node === null || current.maxOffset <= 0) return;
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = Math.max(
      0,
      Math.min(current.maxOffset, event.clientY - rect.top - EDGE - current.thumbHeight / 2),
    );
    node.scrollTop = (offset / current.maxOffset) * current.scrollMax;
  };

  if (metrics.scrollMax <= 0 || metrics.trackHeight <= 0) return null;

  const offset =
    metrics.maxOffset <= 0
      ? 0
      : Math.round((metrics.scrollTop / metrics.scrollMax) * metrics.maxOffset);

  return (
    <div
      className={styles.track}
      data-visible={visible ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : undefined}
      role="scrollbar"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={metrics.scrollMax}
      aria-valuenow={Math.round(Math.min(metrics.scrollMax, Math.max(0, metrics.scrollTop)))}
      style={{ top: metrics.trackTop, height: metrics.trackHeight }}
      onPointerDown={onTrackPointerDown}
      onPointerEnter={() => {
        hoverRef.current = true;
        setVisible(true);
      }}
      onPointerLeave={() => {
        hoverRef.current = false;
        bump();
      }}
    >
      <div
        className={styles.thumb}
        style={{ height: metrics.thumbHeight, transform: `translateY(${EDGE + offset}px)` }}
        onPointerDown={onThumbPointerDown}
        onPointerMove={onThumbPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      />
    </div>
  );
}

/**
 * 钩子形式：返回浮层节点，与组件形式等价；需要在一处集中渲染多个滚动区时使用。
 */
export function useOverlayScrollbars(
  scrollRef: RefObject<HTMLElement | null>,
  hostRef: RefObject<HTMLElement | null>,
  label?: string,
): ReactElement | null {
  return <OverlayScrollbars scrollRef={scrollRef} hostRef={hostRef} label={label} />;
}