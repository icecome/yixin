import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@chisu/shared-types': resolve(__dirname, '../../packages/shared-types/src/index.ts'),
    },
  },
  server: {
    // host: true → 监听 0.0.0.0，保证 127.0.0.1 / localhost / [::1] 三种写法都能访问。
    // （Vite 默认只绑 localhost，在 Windows 上会解析成 [::1]，导致 127.0.0.1:5173 拒绝连接）
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // 字体文件不内联：Vite 默认把 < 4KB 的资产转 base64，
    // 但 CJK 字体分片小的也有 20KB，内联后反而让 CSS 膨胀且无法并行加载。
    assetsInlineLimit: 0,
  },
});
