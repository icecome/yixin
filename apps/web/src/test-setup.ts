/**
 * 全局测试初始化。
 *
 * 1) 注册 jest-dom 断言扩展；
 * 2) **每个用例结束后自动 cleanup**。
 *
 * 为什么必须显式 cleanup：`vitest.config.ts` 关闭了文件级并行
 * （Windows 沙箱下并行 worker 写 %TEMP% 会随机 EPERM），
 * 于是 8 个测试文件共享同一个 jsdom 环境 —— 若不手动卸载上一次 `render()` 的 DOM，
 * 上一个文件的节点会残留到下一个文件，出现 `getMultipleElementsFoundError`
 * 或 `expected <div> to be null` 这类跨文件污染。
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

/**
 * 部分 jsdom 环境下 window.localStorage 只有属性读写，没有 clear/getItem 标准方法。
 * 这里在缺失时补一个内存实现，保证测试的 beforeEach/afterEach 能正常清理。
 */
function ensureLocalStorage(): void {
  const ls = window.localStorage as Storage | undefined;
  if (ls !== undefined && typeof ls.clear === 'function') return;
  const store = new Map<string, string>();
  const shim: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: shim });
}

ensureLocalStorage();

/**
 * jsdom 没有实现 canvas 的 `getContext`，每次调用都会往 stderr 打
 * 「Not implemented」并返回 undefined。首页动画在拿不到 2D 上下文时
 * 本来就降级为空操作，这里直接返回 null：降级路径仍被真实覆盖，
 * 但不让每个用例刷一屏堆栈。
 */
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
}

/**
 * jsdom 没有 ResizeObserver。信纸尺寸、整页限高都靠它观察元素尺寸，
 * 缺失时挂载即抛错。这里补一个永不触发的空实现：
 * 测试只验证结构与交互，尺寸相关断言走纯函数（computeGrid / paperSizeOf）。
 */
if (typeof globalThis.ResizeObserver === 'undefined') {
  class NoopResizeObserver implements ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = NoopResizeObserver as unknown as typeof ResizeObserver;
}

afterEach(() => {
  cleanup();
});
