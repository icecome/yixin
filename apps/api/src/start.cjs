/**
 * 编译产物入口：把 `@chisu/shared-types` 解析到 packages/shared-types/dist（workspace 包）。
 * 必须在任何业务模块 require 之前执行。
 */
const path = require('path');
const Module = require('module');

const sharedDist = path.resolve(__dirname, '../../../packages/shared-types/dist/index.js');
const originalResolve = Module._resolveFilename;

Module._resolveFilename = function patchedResolve(request, ...rest) {
  if (request === '@chisu/shared-types') {
    return sharedDist;
  }
  return originalResolve.call(this, request, ...rest);
};

require('./main.js');
