/**
 * 开发/本地运行用的模块注册钩子（CommonJS require hook）。
 *
 * 为什么需要它：
 * - `tsx`（内部用 esbuild）**不会**产出 `design:paramtypes` 装饰器元数据，
 *   而 NestJS 依赖注入在「构造函数参数类型是类且未显式 @Inject」时必须靠它；
 * - 因此这里用 `@swc/core` 的 `transformSync` 自行实现一个 require hook，
 *   显式打开 `legacyDecorator` + `decoratorMetadata`（与 vitest.config.ts 一致）。
 *
 * 同时把 `@chisu/shared-types` 指向 workspace 源码。
 */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('module');
const swc = require('@swc/core');

const API_ROOT = path.resolve(__dirname);
const SHARED_SRC = path.resolve(__dirname, '../../packages/shared-types/src/index.ts');

// ── 1. `@chisu/shared-types` → workspace 源码 ──
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function patchedResolve(request, ...rest) {
  if (request === '@chisu/shared-types') {
    return SHARED_SRC;
  }
  return originalResolve.call(this, request, ...rest);
};

// ── 2. TypeScript 转译钩子（带装饰器元数据） ──
const SWC_OPTIONS = {
  filename: '',
  jsc: {
    target: 'es2022',
    parser: { syntax: 'typescript', decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
    keepClassNames: true,
  },
  module: { type: 'commonjs' },
  sourceMaps: 'inline',
};

const originalCompile = Module.prototype._compile;

Module.prototype._compile = function patchedCompile(content, filename) {
  const isInApi = filename.startsWith(API_ROOT) && !filename.includes(`${path.sep}node_modules${path.sep}`);
  const isShared = filename.startsWith(path.resolve(__dirname, '../../packages/shared-types/src'));
  const shouldTransform = (isInApi || isShared) && /\.(ts|tsx)$/.test(filename) && !/\.d\.ts$/.test(filename);

  if (!shouldTransform) {
    return originalCompile.call(this, content, filename);
  }

  const { code } = swc.transformSync(content, { ...SWC_OPTIONS, filename });
  return originalCompile.call(this, code, `${filename}.js`);
};

// 让 .ts / .tsx 文件能够被 require 解析到
for (const extension of ['.ts', '.tsx']) {
  if (require.extensions[extension] === undefined) {
    require.extensions[extension] = require.extensions['.js'];
  }
}

void fs; // 保留引用，明确该 hook 只做内存转译，不写盘。
