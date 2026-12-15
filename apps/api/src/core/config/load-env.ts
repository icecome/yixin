/**
 * 环境变量装载：把 .env 文件与默认值**回写**进 process.env，返回类型化 AppEnv。
 *
 * 为什么需要回写：`loadEnv()` 只把默认值收进 AppEnv 结构体，而 @prisma/client 在
 * `new PrismaClient()` 时直接读 `process.env.DATABASE_URL`（schema.prisma:8 的 env()）。
 * 只构造 AppEnv 不回写，就会在 Prisma 侧报 `Environment variable not found: DATABASE_URL`。
 *
 * 查找顺序（先命中先赢，已存在的进程环境变量永远优先于文件）：
 *   1. apps/api/.env        —— Prisma CLI 也只认这个位置
 *   2. <repo>/.env          —— 仓库根，便于多包共享一份
 */
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { loadEnv, type AppEnv } from './env.schema';

/** dev（src/…）与 build（dist/…）下都指向 apps/api */
const API_ROOT = resolve(__dirname, '../../..');
const REPO_ROOT = resolve(API_ROOT, '../..');

export const ENV_CANDIDATES: readonly string[] = [
  resolve(API_ROOT, '.env'),
  resolve(REPO_ROOT, '.env'),
];

let loaded = false;

/** 逐个尝试 .env 候选文件；不覆盖已存在的变量，不因文件缺失报错 */
export function loadEnvFiles(): void {
  if (loaded) return;
  loaded = true;
  for (const path of ENV_CANDIDATES) {
    loadDotenv({ path, override: false });
  }
}

/**
 * 装载 .env 并把最终生效值回写 process.env，保证 Prisma / NODE_ENV / PORT 等
 * 直读 process.env 的模块与 AppEnv 同源。
 */
export function bootstrapEnv(): AppEnv {
  loadEnvFiles();
  const env = loadEnv(process.env);
  for (const [key, value] of Object.entries(env)) {
    process.env[key] = String(value);
  }
  return env;
}
