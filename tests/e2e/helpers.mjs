/**
 * e2e 公共工具：起服、HTTP 调用、断言、轮询等待。
 *
 * 设计要点：
 * - 零外部依赖（只用 Node 内置 fetch / child_process / fs）；
 * - API 由本进程自行 spawn，使用**压缩时钟** env，因此全链路在 1 分钟内跑完；
 * - 每个断言失败都会打印可定位的上下文（步骤名 + 响应体）。
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const E2E_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(E2E_DIR, '../..');
export const API_DIR = resolve(REPO_ROOT, 'apps/api');
export const WEB_DIST = resolve(REPO_ROOT, 'apps/web/dist');

/** 压缩时钟配置（30h → 30s，30min → 8s）。 */
export const E2E_ENV = {
  NODE_ENV: 'test',
  PORT: '3301',
  DATABASE_URL: 'file:./e2e.db',
  DEV_ETA_SCALE: '3600',
  RECALL_WINDOW_MS: '8000',
  DELIVERY_POLL_INTERVAL_MS: '250',
  COMPENSATION_INTERVAL_MS: '1200',
  SYSTEM_LETTER_ETA_SECONDS: '2',
  DELIVERY_BATCH_FAST: '20',
  DELIVERY_BATCH_COMPENSATION: '500',
  DELIVERY_STUCK_RESET_MS: '300000',
  DEFAULT_LIST_LIMIT: '20',
  MAX_LIST_LIMIT: '50',
  // ── F-01 认证（e2e 需要真实注册/登录链路；限流关闭避免干扰主流程）──
  JWT_SECRET: 'e2e-secret',
  BCRYPT_ROUNDS: '4',
  AUTH_RATE_LIMIT_MAX: '0',
  DEV_AUTH_ENABLED: 'true',
};

export const BASE_URL = `http://127.0.0.1:${E2E_ENV.PORT}/api/v1`;

/**
 * 使用 `127.0.0.1` 直连，绕开系统代理（Windows 上 Node 24+ 会读取 HTTP 代理变量，
 * 导致 localhost 请求被代理劫持）。
 */
export function localFetch(url, init) {
  return fetch(url, { ...init, proxy: undefined });
}

// ───────────────────────── 断言与日志 ─────────────────────────

let stepIndex = 0;
const failures = [];

/** 打印步骤标题。 */
export function step(title) {
  stepIndex += 1;
  console.log(`\n[${String(stepIndex).padStart(2, '0')}] ${title}`);
}

/** 记录通过的分项断言。 */
export function ok(message) {
  console.log(`     ✓ ${message}`);
}

/**
 * 断言为真。
 * @param {boolean} condition
 * @param {string} message
 */
export function assert(condition, message) {
  if (!condition) {
    failures.push(message);
    throw new Error(`断言失败：${message}`);
  }
  ok(message);
}

/**
 * 断言相等（宽松比较，打印实际值）。
 */
export function assertEqual(actual, expected, message) {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) {
    failures.push(`${message}（期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}）`);
    throw new Error(`断言失败：${message}（期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}）`);
  }
  ok(`${message} = ${JSON.stringify(actual)}`);
}

/** 失败记录（供收尾汇总）。 */
export function getFailures() {
  return failures.slice();
}

// ───────────────────────── 进程管理 ─────────────────────────

/**
 * 等待 URL 可访问。
 * @param {string} url
 * @param {number} timeoutMs
 */
export async function waitForHttp(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await localFetch(url);
      if (response.status > 0) return true;
    } catch {
      // 还没起来
    }
    await sleep(150);
  }
  throw new Error(`等待 ${url} 超时（${timeoutMs}ms）`);
}

/** sleep。 */
export function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

/**
 * 起 API 子进程（tsx 直接跑 src/main.ts，不需要先 build）。
 * @returns {{ child: import('node:child_process').ChildProcess, logs: string[] }}
 */
export function startApi() {
  // 用 swc-register 钩子跑 TS：esbuild/tsx 不产出装饰器元数据，Nest DI 会失败。
  const child = spawn(process.execPath, ['-r', './swc-register.cjs', 'src/main.ts'], {
    cwd: API_DIR,
    env: { ...process.env, ...E2E_ENV },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', (chunk) => logs.push(String(chunk)));
  child.stderr.on('data', (chunk) => logs.push(String(chunk)));
  return { child, logs };
}

/**
 * 解析 pnpm 可执行文件绝对路径（Windows 优先使用 `pnpm.exe`，避免 `.cmd` 启动问题）。
 * @returns {string}
 */
function resolvePnpm() {
  const fromEnv = process.env.npm_execpath;
  if (typeof fromEnv === 'string' && fromEnv.length > 0 && existsSync(fromEnv)) return fromEnv;
  if (process.platform === 'win32') {
    const candidates = [
      resolve(process.env.LOCALAPPDATA ?? '', 'pnpm/pnpm.exe'),
      resolve(process.env.APPDATA ?? '', 'npm/pnpm.cmd'),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    return 'pnpm.cmd';
  }
  return 'pnpm';
}

/**
 * 以 root `pnpm` 执行根 package.json 里的脚本（必须是 script，不能是 `exec`）。
 * 说明：Windows 下 pnpm 的可执行文件是 `.cmd`，`spawn` 需要 `shell: true` 才能启动。
 * @param {string[]} args 例如 `['e2e:setup']`
 * @param {Record<string,string>} env
 */
function runRootScript(args, env) {
  const pnpmCmd = resolvePnpm();
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(pnpmCmd, args, {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
      stdio: 'inherit',
      shell: true,
    });
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`pnpm ${args.join(' ')} 失败（exit ${code}）`));
    });
  });
}

/**
 * 重建 e2e 数据库并播种（独立文件 prisma/e2e.db，避免污染 dev.db）。
 */
export async function resetDatabase() {
  await runRootScript(['e2e:setup'], E2E_ENV);
}

/**
 * 调用 API。
 * @param {string} method
 * @param {string} path 相对 /api/v1 的路径
 * @param {{ userId?: string|null, body?: unknown, headers?: Record<string,string> }} options
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function api(method, path, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers ?? {}) };
  if (options.userId !== undefined && options.userId !== null) headers['x-dev-user'] = options.userId;
  let body;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await localFetch(`${BASE_URL}${path}`, { method, headers, body });
  const text = await response.text();
  let parsed = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  return { status: response.status, body: parsed };
}

/**
 * 轮询直到 predicate 为真。
 * @template T
 * @param {() => Promise<T>} fn
 * @param {(value: T) => boolean} predicate
 * @param {{ timeoutMs?: number, intervalMs?: number, label?: string }} options
 */
export async function waitUntil(fn, predicate, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000;
  const intervalMs = options.intervalMs ?? 150;
  const started = Date.now();
  let lastValue;
  while (Date.now() - started < timeoutMs) {
    lastValue = await fn();
    if (predicate(lastValue)) return lastValue;
    await sleep(intervalMs);
  }
  throw new Error(
    `等待条件超时（${options.label ?? 'waitUntil'}，${timeoutMs}ms），最后取值：${JSON.stringify(lastValue)?.slice(0, 500)}`,
  );
}

/** 断言目录/文件存在。 */
export function assertFileExists(path, message) {
  assert(existsSync(path), message);
}
