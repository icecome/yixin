import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@chisu/shared-types': resolve(__dirname, '../../packages/shared-types/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
    css: false,
    // 关闭文件级并行：Windows 沙箱下并行 worker 写 %TEMP%\<rand>\web\<hash>
    // 会随机 EPERM（"operation not permitted"），导致随机丢测试文件且退出码为 1。
    // 串行执行可稳定复现 27 例全绿；本套件总耗时约 3s，串行的代价可忽略。
    fileParallelism: false,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
