/**
 * 环境变量唯一出口：读取 + 类型化 + 默认值。
 * 所有时长必须经此收口，禁止在 service 里散落 `process.env`。
 */

export interface AppEnv {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  RECALL_WINDOW_MS: number;
  SYSTEM_LETTER_ETA_SECONDS: number;
  DEV_ETA_SCALE: number;
  DELIVERY_POLL_INTERVAL_MS: number;
  COMPENSATION_INTERVAL_MS: number;
  DELIVERY_BATCH_FAST: number;
  DELIVERY_BATCH_COMPENSATION: number;
  DELIVERY_STUCK_RESET_MS: number;
  DEFAULT_LIST_LIMIT: number;
  MAX_LIST_LIMIT: number;
  // ── F-01 认证 ──
  JWT_SECRET: string;
  ACCESS_TOKEN_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_SECONDS: number;
  BCRYPT_ROUNDS: number;
  AUTH_RATE_LIMIT_WINDOW_MS: number;
  AUTH_RATE_LIMIT_MAX: number;
  /** 匿名发信限流：窗口内每 IP 允许的封数（0 = 关闭） */
  PUBLIC_SEND_RATE_LIMIT_MAX: number;
  PUBLIC_SEND_RATE_LIMIT_WINDOW_MS: number;
  /** 开发态替身认证（x-dev-user）是否启用：仅在非 production 且显式开启时生效 */
  DEV_AUTH_ENABLED: boolean;
  /** 图片附件单张上限（字节），默认 2MB */
  ATTACHMENT_MAX_BYTES: number;
  /** 单封信最多图片数，默认 3 */
  ATTACHMENT_MAX_COUNT: number;
  /** 附件落盘目录，相对 apps/api 或绝对路径 */
  ATTACHMENT_DIR: string;
  /** 面板图标单张上限（字节），默认 512KB：图标只在 64px 方块里显示，不需要大图 */
  ICON_MAX_BYTES: number;
  /** 图标落盘目录，相对 apps/api 或绝对路径。与附件分开，便于单独清理 */
  ICON_DIR: string;
}

function readInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

function readFloat(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function readString(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  return trimmed !== undefined && trimmed.length > 0 ? trimmed : fallback;
}

function readBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  const v = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

/**
 * 从 process.env（或自定义 source）构造类型化 env。
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  return {
    NODE_ENV: source.NODE_ENV ?? 'development',
    PORT: readInt(source.PORT, 3001),
    DATABASE_URL: source.DATABASE_URL ?? 'file:./dev.db',
    RECALL_WINDOW_MS: readInt(source.RECALL_WINDOW_MS, 30 * 60 * 1000),
    SYSTEM_LETTER_ETA_SECONDS: readInt(source.SYSTEM_LETTER_ETA_SECONDS, 180),
    DEV_ETA_SCALE: readFloat(source.DEV_ETA_SCALE, 1),
    DELIVERY_POLL_INTERVAL_MS: readInt(source.DELIVERY_POLL_INTERVAL_MS, 1000),
    COMPENSATION_INTERVAL_MS: readInt(source.COMPENSATION_INTERVAL_MS, 60000),
    DELIVERY_BATCH_FAST: readInt(source.DELIVERY_BATCH_FAST, 20),
    DELIVERY_BATCH_COMPENSATION: readInt(source.DELIVERY_BATCH_COMPENSATION, 500),
    DELIVERY_STUCK_RESET_MS: readInt(source.DELIVERY_STUCK_RESET_MS, 300000),
    DEFAULT_LIST_LIMIT: readInt(source.DEFAULT_LIST_LIMIT, 20),
    MAX_LIST_LIMIT: readInt(source.MAX_LIST_LIMIT, 50),
    JWT_SECRET: source.JWT_SECRET ?? 'chisu-dev-only-secret-change-in-production',
    ACCESS_TOKEN_TTL_SECONDS: readInt(source.ACCESS_TOKEN_TTL_SECONDS, 15 * 60),
    REFRESH_TOKEN_TTL_SECONDS: readInt(source.REFRESH_TOKEN_TTL_SECONDS, 30 * 24 * 60 * 60),
    BCRYPT_ROUNDS: readInt(source.BCRYPT_ROUNDS, 10),
    AUTH_RATE_LIMIT_WINDOW_MS: readInt(source.AUTH_RATE_LIMIT_WINDOW_MS, 60 * 1000),
    AUTH_RATE_LIMIT_MAX: readInt(source.AUTH_RATE_LIMIT_MAX, 10),
    PUBLIC_SEND_RATE_LIMIT_MAX: readInt(source.PUBLIC_SEND_RATE_LIMIT_MAX, 10),
    PUBLIC_SEND_RATE_LIMIT_WINDOW_MS: readInt(source.PUBLIC_SEND_RATE_LIMIT_WINDOW_MS, 60 * 1000),
    DEV_AUTH_ENABLED: readBool(source.DEV_AUTH_ENABLED, true),
    ATTACHMENT_MAX_BYTES: readInt(source.ATTACHMENT_MAX_BYTES, 2 * 1024 * 1024),
    ATTACHMENT_MAX_COUNT: readInt(source.ATTACHMENT_MAX_COUNT, 3),
    ATTACHMENT_DIR: readString(source.ATTACHMENT_DIR, 'uploads'),
    ICON_MAX_BYTES: readInt(source.ICON_MAX_BYTES, 512 * 1024),
    ICON_DIR: readString(source.ICON_DIR, 'uploads/icons'),
  };
}
