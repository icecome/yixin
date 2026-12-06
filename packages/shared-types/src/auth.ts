/**
 * 认证与身份契约（F-01 / F-02）。
 *
 * 设计约束：
 * - `AuthUser` 与 JWT payload 同形（`{ id, handle, displayName }`），业务层零改动；
 * - 插画头像只允许预设 key（`AVATAR_PRESET_KEYS`），**拒绝真实照片**（URL / data: / 文件）；
 * - 时区只接受 IANA 名称，校验函数 `isValidIanaTimezone` 前后端共用。
 */

/** 替身认证用户形状（与 JWT payload 同形，业务层零改动替换）。 */
export interface AuthUser {
  id: string;
  handle: string;
  displayName: string;
}

// ───────────────────────── 插画头像（拒真实照片） ─────────────────────────

export interface AvatarPreset {
  key: string;
  label: string;
  /** 插画主色（前端渲染 SVG 插画用） */
  accent: string;
  /** 插画副色 */
  tint: string;
}

/**
 * 预设插画头像（12 款）。**只允许这些 key**——照片/外链一律拒绝。
 */
export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { key: 'fern', label: '蕨叶', accent: '#4a6b4a', tint: '#dfe8dc' },
  { key: 'lantern', label: '纸灯', accent: '#a8802f', tint: '#f2e8cf' },
  { key: 'whale', label: '鲸', accent: '#2f4858', tint: '#d8e2e8' },
  { key: 'owl', label: '猫头鹰', accent: '#6b5b45', tint: '#e8e0d2' },
  { key: 'fox', label: '狐狸', accent: '#a8452f', tint: '#f0dcd6' },
  { key: 'moon', label: '月', accent: '#4a4a6b', tint: '#e2e2ee' },
  { key: 'crane', label: '鹤', accent: '#3d5a5a', tint: '#dce8e8' },
  { key: 'letter', label: '信笺', accent: '#8a7a63', tint: '#f0e9dd' },
  { key: 'kite', label: '纸鸢', accent: '#7a4a5a', tint: '#eedde3' },
  { key: 'stone', label: '石', accent: '#5a5a5a', tint: '#e6e6e6' },
  { key: 'pine', label: '松', accent: '#3f5a3f', tint: '#dbe6db' },
  { key: 'ink', label: '墨滴', accent: '#1f1c18', tint: '#e3e0da' },
] as const;

export const AVATAR_PRESET_KEYS: readonly string[] = AVATAR_PRESETS.map((item) => item.key);

/** 是否合法插画头像 key（唯一判定，服务端强制）。 */
export function isAvatarPresetKey(value: unknown): value is string {
  return typeof value === 'string' && AVATAR_PRESET_KEYS.includes(value);
}

/**
 * 是否「像真实照片/外链」的输入（用于给出明确拒绝文案）。
 * 命中即说明用户试图上传照片或外链——F-02 明确不做照片头像。
 */
export function looksLikePhotoOrUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const v = value.trim().toLowerCase();
  if (v.length === 0) return false;
  return (
    v.startsWith('data:image') ||
    v.startsWith('http://') ||
    v.startsWith('https://') ||
    v.startsWith('file:') ||
    v.startsWith('blob:') ||
    /\.(jpe?g|png|gif|webp|heic|bmp|svg)(\?|#|$)/.test(v) ||
    v.includes('base64,')
  );
}

// ───────────────────────── 兴趣标签 ─────────────────────────

export const INTEREST_TAGS: readonly string[] = [
  '阅读',
  '写信',
  '旅行',
  '电影',
  '音乐',
  '摄影',
  '咖啡',
  '手账',
  '植物',
  '天文',
  '历史',
  '哲学',
  '诗歌',
  '徒步',
  '烘焙',
  '书法',
  '旧物',
  '猫',
  '狗',
  '海洋',
  '雨天',
  '冬天',
  '电台',
  '博物馆',
] as const;

export const MAX_INTERESTS = 5;
export const MAX_INTEREST_LENGTH = 12;

// ───────────────────────── 时区（IANA） ─────────────────────────

/** 常用 IANA 时区（前端下拉；服务端用 isValidIanaTimezone 兜底校验任意合法值）。 */
export const COMMON_TIMEZONES: readonly string[] = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Asia/Bangkok',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Moscow',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
] as const;

/**
 * IANA 时区校验（前后端同一实现）。
 * 依赖 `Intl.DateTimeFormat` 对非法时区抛 RangeError 的行为。
 */
export function isValidIanaTimezone(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const tz = value.trim();
  if (tz.length === 0 || tz.length > 64) return false;
  // 拒绝明显的偏移量写法（+08:00 / GMT+8 之类），只接受 IANA 名称
  if (/^[+-]?\d{1,2}:?\d{2}$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ───────────────────────── 邮箱 / 密码 ─────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** 邮箱归一（小写 + 去空白）。 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** 邮箱格式校验（归一后判断）。 */
export function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const email = normalizeEmail(value);
  return email.length <= 254 && EMAIL_RE.test(email);
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

/**
 * 密码强度校验（字母 + 数字，8–64 位）。
 * @returns 不合法时返回中文原因，合法返回 null。
 */
export function validatePasswordStrength(value: unknown): string | null {
  if (typeof value !== 'string') return '密码不能为空';
  if (value.length < PASSWORD_MIN_LENGTH) return `密码至少 ${PASSWORD_MIN_LENGTH} 位`;
  if (value.length > PASSWORD_MAX_LENGTH) return `密码最多 ${PASSWORD_MAX_LENGTH} 位`;
  if (!/[a-zA-Z]/.test(value)) return '密码需包含字母';
  if (!/\d/.test(value)) return '密码需包含数字';
  if (/\s/.test(value)) return '密码不能包含空格';
  return null;
}

// ───────────────────────── 昵称 / 简介 ─────────────────────────

export const DISPLAY_NAME_MIN_LENGTH = 1;
export const DISPLAY_NAME_MAX_LENGTH = 20;
export const WRITING_STYLE_MAX_LENGTH = 200;

/**
 * 昵称校验：1–20 字符，禁止控制字符与换行。
 * @returns 不合法时返回中文原因，合法返回 null。
 */
export function validateDisplayName(value: unknown): string | null {
  if (typeof value !== 'string') return '请填写昵称';
  const name = value.trim();
  if (name.length < DISPLAY_NAME_MIN_LENGTH) return '请填写昵称';
  if (name.length > DISPLAY_NAME_MAX_LENGTH) return `昵称最多 ${DISPLAY_NAME_MAX_LENGTH} 个字`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return '昵称不能包含换行或控制字符';
  return null;
}

// ───────────────────────── 令牌与资料 DTO ─────────────────────────

/** 令牌对（access 短、refresh 长，refresh 轮换）。 */
export interface AuthTokens {
  tokenType: 'Bearer';
  accessToken: string;
  /** access 过期时刻（ISO 8601 UTC） */
  accessTokenExpiresAt: string;
  refreshToken: string;
  /** refresh 过期时刻（ISO 8601 UTC） */
  refreshTokenExpiresAt: string;
}

/** 对外用户资料（不含密码哈希）。 */
export interface UserProfile {
  id: string;
  handle: string;
  email: string | null;
  displayName: string;
  avatarKey: string | null;
  interests: string[];
  writingStyle: string | null;
  timezone: string;
  city: string | null;
  country: string | null;
  isSystem: boolean;
  /** 身份配置是否已完成（F-02 验收） */
  profileCompleted: boolean;
  /** 隐私协议同意时刻 */
  termsAcceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── F-01 注册 / 登录 / 刷新 / 登出 ──

export interface RegisterRequest {
  email: string;
  password: string;
  displayName?: string | null;
  /** 必须显式勾选隐私协议（false / 缺省 → 400 TERMS_NOT_ACCEPTED） */
  acceptedTerms: boolean;
  /** 协议版本（便于留痕，可选） */
  termsVersion?: string | null;
}

export interface RegisterResponse {
  user: UserProfile;
  tokens: AuthTokens;
  /** true = 本次真正创建；false = 幂等命中已有账号 */
  created: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: UserProfile;
  tokens: AuthTokens;
}

export interface RefreshRequest {
  refreshToken: string;
}

export interface RefreshResponse {
  user: UserProfile;
  tokens: AuthTokens;
}

export interface LogoutRequest {
  refreshToken?: string | null;
  /** true = 撤销该用户全部 refresh token */
  allDevices?: boolean;
}

export interface LogoutResponse {
  ok: true;
  revoked: number;
}

// ── F-02 身份配置 ──

export interface UpdateProfileRequest {
  displayName?: string;
  avatarKey?: string;
  interests?: string[];
  writingStyle?: string | null;
  timezone?: string;
  city?: string | null;
  country?: string | null;
}

export interface MeResponse {
  user: UserProfile;
}

/** 隐私协议/用户协议版本（前端展示与留痕）。 */
export const TERMS_VERSION = '2026-12-01';

/** 当前协议文案摘要（前端弹层展示；正式文本由合规文档承载）。 */
export const TERMS_SUMMARY = {
  privacy:
    '我们仅收集提供书信服务所必需的信息：邮箱（登录）、昵称/插画头像/兴趣标签/时区（展示与送达时间解释）、信件内容（通信本体）。不收集照片、通讯录、精确定位。',
  userAgreement:
    '你承诺不发送违法、侵权、骚扰或垃圾信息；平台对违规内容可做删除与处置。信件为私密通信，除法律要求外不向第三方提供。',
} as const;

/** 会话响应里常用的「配置是否完成」判定。 */
export function isProfileComplete(
  user: Pick<UserProfile, 'displayName' | 'avatarKey' | 'interests' | 'timezone'>,
): boolean {
  return (
    typeof user.displayName === 'string' &&
    user.displayName.trim().length > 0 &&
    isAvatarPresetKey(user.avatarKey) &&
    Array.isArray(user.interests) &&
    user.interests.length > 0 &&
    isValidIanaTimezone(user.timezone)
  );
}
