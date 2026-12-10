/**
 * 公共信件与邮箱往来契约（本轮新增的展示层）。
 *
 * 与状态机的关系：
 * - 状态机（`letter-status.ts`）描述「信怎么走」，本文件描述「人怎么看」；
 * - 两者正交，`letterNo` 只是公共查询键，不参与状态流转；
 * - 公共视图刻意不暴露 permissions / events / thread / receipt，
 *   避免「凭编号看一封信」被扩展成「按邮箱翻别人的信箱」。
 */
import { normalizeEmail } from './auth';

/** 信件来源。 */
export const LetterSource = {
  /** 注册账号发出 */
  ACCOUNT: 'ACCOUNT',
  /** 匿名访客发出 */
  ANONYMOUS: 'ANONYMOUS',
} as const;
export type LetterSource = (typeof LetterSource)[keyof typeof LetterSource];
export const LETTER_SOURCE_VALUES: readonly LetterSource[] = Object.values(LetterSource);

/** 可见范围。 */
export const LetterVisibility = {
  PRIVATE: 'private',
  PUBLIC: 'public',
} as const;
export type LetterVisibility = (typeof LetterVisibility)[keyof typeof LetterVisibility];
export const LETTER_VISIBILITY_VALUES: readonly LetterVisibility[] = Object.values(LetterVisibility);

/** 信箱方向筛选。 */
export const MailDirection = {
  ALL: 'all',
  IN: 'in',
  OUT: 'out',
} as const;
export type MailDirection = (typeof MailDirection)[keyof typeof MailDirection];
export const MAIL_DIRECTION_VALUES: readonly MailDirection[] = Object.values(MailDirection);

/** 公共编号格式：YX-YYYYMMDD-XXXX（字母数字，排除易混字符）。 */
export const LETTER_NO_PATTERN = /^YX-\d{8}-[A-Z0-9]{4}$/;
/** 归一化编号时使用的字母表（排除 I / O / 0 / 1）。 */
export const LETTER_NO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * 编号归一化：去空白 + 大写。
 * 查询与写入都必须走这里，避免大小写与空格造成「编号存在但查不到」。
 */
export function normalizeLetterNo(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/**
 * 往来键：双方邮箱规范化后按字典序拼接。
 * 用于「与某个地址的全部往来」，不参与权限判定。
 *
 * 邮箱归一复用 `auth.ts` 的 `normalizeEmail`（唯一实现，避免两套规则漂移）。
 */
export function buildThreadKey(a: string, b: string): string {
  const first = normalizeEmail(a);
  const second = normalizeEmail(b);
  return first <= second ? `${first}|${second}` : `${second}|${first}`;
}

// ───────────────────────── 公共发信 ─────────────────────────

/** 公共发信请求（匿名与注册用户共用；注册用户忽略 contactEmail）。 */
export interface CreatePublicLetterRequest {
  /** 收件邮箱，必填 */
  toEmail: string;
  /** 匿名联系邮箱，选填，仅作为回信线索 */
  contactEmail?: string | null;
  /** 标题，选填 */
  title?: string | null;
  /** 纯文本正文，必填 */
  contentText: string;
  /** 富文本正文，选填 */
  contentHtml?: string | null;
  /** 可见范围，默认 private */
  visibility?: LetterVisibility;
  /** 落款：注册用户默认取昵称，匿名可为空 */
  signature?: string | null;
  /**
   * 是否在信中向收件人展示发件邮箱。
   * - 注册用户：false 时展示昵称，默认 true（保持现状）
   * - 匿名用户：仅当提供联系邮箱时有效
   */
  showEmail?: boolean;
  /** 回信指向的原信编号（公共编号，非内部 id） */
  replyToLetterNo?: string | null;
  /** 已上传待绑定的附件 id 列表（先传后绑，避免孤儿文件） */
  attachmentIds?: string[];
}

/** 公共发信响应。 */
export interface CreatePublicLetterResponse {
  /** 公共编号，寄出后立即展示 */
  letterNo: string;
  /** 信件内部 id（注册用户用于跳转详情） */
  letterId: string;
  /** 状态机当前状态 */
  status: string;
  /** 来源 */
  source: LetterSource;
  createdAt: string;
  /** 面向用户的一句话反馈 */
  message: string;
}

// ───────────────────────── 公共单封视图 ─────────────────────────

/**
 * 凭编号查看的单封视图。
 *
 * 刻意不含：permissions / events / thread / receipt / 其他信件。
 */
/** 图片附件（正文之外的独立存储，随信件同生命周期）。 */
export interface LetterAttachmentView {
  /** 附件 id，用于删除与鉴权访问 */
  id: string;
  /** 访问路径（相对 API 根），前端拼 baseUrl 后作为 img src */
  url: string;
  /** 原始文件名，alt 与下载名 */
  name: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
}

export interface PublicLetterView {
  letterNo: string;
  title: string;
  /** 展示用发件标识：showEmail 为 true 时是邮箱，false 时是昵称 */
  fromEmail: string;
  toEmail: string;
  /** 发件人落款；空表示未填写 */
  signature: string | null;
  /** 回信指向的原信编号；非回信为 null */
  replyToLetterNo: string | null;
  createdAt: string;
  contentText: string;
  contentHtml: string | null;
  /** 图片附件；无附件为空数组 */
  attachments: LetterAttachmentView[];
  /** 固定为「仅展示编号对应的一封信」，前端原样展示 */
  scopeNotice: string;
}

// ───────────────────────── 注册用户邮箱往来 ─────────────────────────

/** 邮箱往来列表项。 */
export interface MeLetterSummary {
  letterNo: string;
  letterId: string;
  /** 相对当前账号：收到 / 发出 */
  direction: 'in' | 'out';
  /** 对方邮箱 */
  otherEmail: string;
  title: string;
  preview: string;
  createdAt: string;
  status: string;
}

/** 邮箱往来列表响应。 */
export interface MeLettersResponse {
  /** 当前账号邮箱（服务端归一后返回，便于前端展示与自检） */
  email: string;
  items: MeLetterSummary[];
  nextCursor: string | null;
}

/** 邮箱往来列表查询。 */
export interface MeLettersQuery {
  direction?: MailDirection;
  /** 编号 / 对方邮箱 / 标题 / 正文 的模糊搜索 */
  q?: string;
  cursor?: string;
  limit?: number;
}

/** 注册用户按编号查看详情。 */
export interface MeLetterDetail {
  letterNo: string;
  letterId: string;
  title: string;
  fromEmail: string;
  toEmail: string;
  createdAt: string;
  contentText: string;
  contentHtml: string | null;
  /** 发件人落款；空表示未填写 */
  signature: string | null;
  /** 图片附件；无附件为空数组 */
  attachments: LetterAttachmentView[];
  status: string;
  /** 当前账号是否为这封信的参与者 */
  isParticipant: boolean;
  /** 仅参与者可看往来列表 */
  canViewThread: boolean;
  /** 参与者可见的状态机权限；非参与者为 null */
  permissions: import('./permissions').LetterPermissions | null;
}

/** 往来串（仅参与者可见）。 */
export interface MeThreadResponse {
  threadKey: string;
  otherEmail: string;
  items: MeLetterSummary[];
}
