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
afterEach(() => {
    cleanup();
});
