/**
 * 动效策略的单测。
 *
 * 本轮的关键变化：**没有「不播放」这个档位**。
 * 上一轮实现过一个「减少动效」按钮，点一次就把 `still` 写进 localStorage，
 * 之后每次访问都直接定格 —— 用户再也看不到动画。这个能力已经删掉，
 * 因此这里断言的是「任何情况下都返回可播放的档位」。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearLegacyMotionPreference,
  intensityFor,
  observeReducedMotion,
  prefersReducedMotion,
  resolveMotionMode,
  timeScaleFor,
  type MotionMode,
} from '../motion';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('档位判定', () => {
  it('系统减少动态时不取消播放，只降到 calm', () => {
    expect(resolveMotionMode(true)).toBe('calm');
  });

  it('系统未开启减少动态时走完整档', () => {
    expect(resolveMotionMode(false)).toBe('full');
  });

  it('任何输入都返回可播放的档位，不存在「不播放」', () => {
    const modes = new Set<MotionMode>([resolveMotionMode(true), resolveMotionMode(false)]);
    expect(modes.has('full')).toBe(true);
    expect(modes.has('calm')).toBe(true);
    expect(modes.size).toBe(2);
  });

  it('calm 档放慢且降低幅度，但不改变叙事与终态', () => {
    expect(timeScaleFor('full')).toBe(1);
    expect(timeScaleFor('calm')).toBeGreaterThan(1);
    expect(intensityFor('full')).toBe(1);
    expect(intensityFor('calm')).toBeLessThan(1);
    expect(intensityFor('calm')).toBeGreaterThan(0);
  });
});

describe('遗留标记清理', () => {
  it('清掉上一版的 yixin-motion=still，避免首页永久定格', () => {
    window.localStorage.setItem('yixin-motion', 'still');
    clearLegacyMotionPreference();
    expect(window.localStorage.getItem('yixin-motion')).toBeNull();
  });

  it('没有该键时调用不报错', () => {
    expect(() => clearLegacyMotionPreference()).not.toThrow();
  });
});

describe('系统媒体查询', () => {
  it('matchMedia 返回命中时判定为减少动态', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    expect(prefersReducedMotion()).toBe(true);
  });

  it('环境不支持 matchMedia 时按未开启处理', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('订阅系统偏好变化，取消函数可移除监听', () => {
    const listeners: ((event: { matches: boolean }) => void)[] = [];
    const removeEventListener = vi.fn((_type: string, handler: (event: { matches: boolean }) => void) => {
      const index = listeners.indexOf(handler);
      if (index >= 0) listeners.splice(index, 1);
    });
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_type: string, handler: (event: { matches: boolean }) => void) => {
        listeners.push(handler);
      },
      removeEventListener,
    }));

    const seen: boolean[] = [];
    const unsubscribe = observeReducedMotion((reduced) => seen.push(reduced));
    listeners.forEach((listener) => listener({ matches: true }));
    expect(seen).toEqual([true]);

    unsubscribe();
    expect(removeEventListener).toHaveBeenCalled();
    expect(listeners.length).toBe(0);
  });
});
