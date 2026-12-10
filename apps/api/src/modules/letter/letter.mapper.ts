/**
 * Prisma row → API DTO 映射（唯一对外序列化出口）。
 * - JSON 字段反序列化（etaSnapshot / payload）
 * - 时间一律 `toISOString()`
 * - preview 取 contentMd 前 120 字并去换行
 */
import {
  isEnvelopeType,
  isLetterStatus,
  normalizeEmail,
  type EtaBreakdownDto,
  type EtaResult,
  type LetterDetail,
  type LetterEventDto,
  type LetterSummary,
  type MeLetterDetail,
  type MeLetterSummary,
  type PublicLetterView,
  type QuoteDto,
} from '@chisu/shared-types';
import type {
  Letter,
  LetterEvent,
  LetterVersion,
  User,
} from '@prisma/client';
import type { LetterAttachmentView, LetterPermissions } from '@chisu/shared-types';

export type LetterWithUsers = Letter & { sender: User | null; recipient: User | null };

const PREVIEW_LENGTH = 120;
const DEFAULT_QUOTE_EXCERPT_LENGTH = 200;

/** 匿名发件人在展示层的占位名称。 */
export const ANONYMOUS_SENDER_NAME = '匿名访客';

/** 摘要正文来源：优先纯文本快照，回落到 contentMd。 */
export function resolveBodyText(row: Pick<Letter, 'contentText' | 'contentMd'>): string {
  if (row.contentText !== null && row.contentText.trim().length > 0) return row.contentText;
  return row.contentMd;
}

/**
 * 发件人展示标识。
 *
 * 优先级：showEmail=false 时用昵称（注册）或占位名（匿名）；
 * 否则按 账号邮箱 → 联系邮箱 → 匿名占位。
 */
export function resolveFromEmail(row: LetterWithUsers): string {
  if (row.showEmail === false) {
    return row.sender?.displayName ?? ANONYMOUS_SENDER_NAME;
  }
  if (row.fromEmail !== null && row.fromEmail.length > 0) return row.fromEmail;
  if (row.fromAccountEmail !== null && row.fromAccountEmail.length > 0) return row.fromAccountEmail;
  if (row.contactEmail !== null && row.contactEmail.length > 0) return row.contactEmail;
  return ANONYMOUS_SENDER_NAME;
}

/** 发件人展示名：有账号取昵称，匿名为占位名。 */
export function resolveSenderName(row: LetterWithUsers): string {
  return row.sender?.displayName ?? ANONYMOUS_SENDER_NAME;
}

/** 收件人展示名：有账号取昵称，否则回落到邮箱。 */
export function resolveRecipientName(row: LetterWithUsers): string {
  if (row.recipient !== null) return row.recipient.displayName;
  if (row.toEmail !== null && row.toEmail.length > 0) return row.toEmail;
  return '未知收件人';
}

/** 把 contentMd 压成单行 preview。 */
export function buildPreview(contentMd: string): string {
  const flat = contentMd.replace(/\s+/g, ' ').trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH)}…` : flat;
}

/** 安全解析 JSON 文本。 */
export function parseJson<T>(raw: string | null): T | null {
  if (raw === null || raw.length === 0) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/**
 * 由 EtaResult 提取 EtaBreakdownDto（前端渲染用）。
 */
export function toEtaBreakdown(eta: EtaResult | null): EtaBreakdownDto | null {
  if (eta === null) return null;
  return {
    baseHours: eta.baseHours,
    baseReason: eta.baseReason,
    distanceHours: eta.distanceHours,
    distanceReason: eta.distanceReason,
    totalHours: eta.totalHours,
    formulaText: eta.formulaText,
    ruleVersion: eta.ruleVersion,
    envelopeExcluded: true,
  };
}

export interface MapDetailOptions {
  permissions: LetterPermissions;
  quote: QuoteDto | null;
  box?: LetterSummary['box'];
}

export function mapLetterSummary(
  row: LetterWithUsers,
  box: LetterSummary['box'],
  hasUnreadReply: boolean,
): LetterSummary {
  return {
    id: row.id,
    box,
    status: isLetterStatus(row.status) ? row.status : 'DRAFT',
    subject: row.subject,
    preview: buildPreview(resolveBodyText(row)),
    sender: { id: row.sender?.id ?? '', displayName: resolveSenderName(row) },
    recipient: { id: row.recipient?.id ?? '', displayName: resolveRecipientName(row) },
    etaAt: toIso(row.etaAt),
    deliveredAt: toIso(row.deliveredAt),
    openedAt: toIso(row.openedAt),
    sentAt: toIso(row.sentAt),
    recallDeadlineAt: toIso(row.recallDeadlineAt),
    rootLetterId: row.rootLetterId,
    hasUnreadReply,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapLetterDetail(row: LetterWithUsers, options: MapDetailOptions): LetterDetail {
  const eta = parseJson<EtaResult>(row.etaSnapshot);
  return {
    id: row.id,
    status: isLetterStatus(row.status) ? row.status : 'DRAFT',
    subject: row.subject,
    contentMd: resolveBodyText(row),
    envelopeType: row.envelopeType !== null && isEnvelopeType(row.envelopeType) ? row.envelopeType : null,
    version: row.version,
    sender: { id: row.sender?.id ?? '', displayName: resolveSenderName(row), city: row.sender?.city ?? null },
    recipient: {
      id: row.recipient?.id ?? '',
      displayName: resolveRecipientName(row),
      city: row.recipient?.city ?? null,
    },
    replyToId: row.replyToId,
    rootLetterId: row.rootLetterId,
    quote: options.quote,
    etaAt: toIso(row.etaAt),
    etaBreakdown: toEtaBreakdown(eta),
    recallDeadlineAt: toIso(row.recallDeadlineAt),
    sealedAt: toIso(row.sealedAt),
    sentAt: toIso(row.sentAt),
    inTransitAt: toIso(row.inTransitAt),
    deliveredAt: toIso(row.deliveredAt),
    openedAt: toIso(row.openedAt),
    repliedAt: toIso(row.repliedAt),
    recalledAt: toIso(row.recalledAt),
    permissions: options.permissions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type LetterEventWithActor = LetterEvent & { actor: User | null };

export function mapLetterEvent(row: LetterEventWithActor): LetterEventDto {
  const payload = parseJson<Record<string, unknown>>(row.payload) ?? {};
  return {
    id: row.id,
    type: row.type,
    actor: row.actor ? { id: row.actor.id, displayName: row.actor.displayName } : null,
    occurredAt: row.occurredAt.toISOString(),
    payload,
  };
}

/**
 * 从引用快照构建 QuoteDto（回信草稿的引用块来源）。
 */
export function buildQuote(sourceLetterId: string, sourceContent: string, excerpt?: string | null): QuoteDto {
  const normalized = typeof excerpt === 'string' && excerpt.trim().length > 0 ? excerpt.trim() : null;
  const chosen = normalized ?? sourceContent.replace(/\s+/g, ' ').trim().slice(0, DEFAULT_QUOTE_EXCERPT_LENGTH);
  return { sourceLetterId, excerpt: chosen };
}

/**
 * 引用块模板：`> 逐行` + 空行留白。
 */
export function buildQuoteBlockTemplate(excerpt: string): string {
  const lines = excerpt.split(/\r?\n/);
  const quoted = lines.map((line) => `> ${line}`).join('\n');
  return `${quoted}\n\n`;
}

export function mapVersionSnapshot(row: LetterVersion): {
  id: string;
  letterId: string;
  version: number;
  subject: string | null;
  contentMd: string;
  envelopeType: string | null;
  reason: string;
  createdAt: string;
} {
  return {
    id: row.id,
    letterId: row.letterId,
    version: row.version,
    subject: row.subject,
    contentMd: row.contentMd,
    envelopeType: row.envelopeType,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

// ───────────────────────── 公共视图（展示层，不涉及状态机） ─────────────────────────

/** 公共单封视图的固定边界声明。 */
export const PUBLIC_SCOPE_NOTICE = '仅展示编号对应的一封信，不提供该收件人的其他信件。';

/**
 * 凭编号查看的单封视图。
 *
 * 刻意不含 permissions / events / thread / receipt：编号是公共查询键，
 * 不是账号身份，任何「顺带」返回的数据都会变成信息泄漏面。
 */
export interface MapPublicViewOptions {
  /** 回信指向的原信编号；由 service 查好后传入，mapper 不碰数据库 */
  replyToLetterNo?: string | null;
  /** 图片附件；由 service 查好后传入 */
  attachments?: LetterAttachmentView[];
}

export function mapPublicLetterView(
  row: LetterWithUsers,
  options: MapPublicViewOptions = {},
): PublicLetterView {
  const body = resolveBodyText(row);
  return {
    letterNo: row.letterNo ?? '',
    title: row.subject !== null && row.subject.length > 0 ? row.subject : buildPreview(body),
    fromEmail: resolveFromEmail(row),
    toEmail: row.toEmail ?? '',
    signature: row.signature,
    replyToLetterNo: options.replyToLetterNo ?? null,
    createdAt: row.createdAt.toISOString(),
    contentText: body,
    contentHtml: row.contentHtml,
    attachments: options.attachments ?? [],
    scopeNotice: PUBLIC_SCOPE_NOTICE,
  };
}

/** 邮箱往来列表项：`direction` 由调用方按当前账号邮箱判定。 */
export function mapMeLetterSummary(
  row: LetterWithUsers,
  currentEmail: string,
): MeLetterSummary {
  const normalizedCurrent = normalizeEmail(currentEmail);
  const from = normalizeEmail(resolveFromEmail(row));
  const to = normalizeEmail(row.toEmail ?? '');
  const isOut = from === normalizedCurrent && to !== normalizedCurrent;
  const otherEmail = isOut ? row.toEmail ?? '' : resolveFromEmail(row);
  const body = resolveBodyText(row);
  return {
    letterNo: row.letterNo ?? '',
    letterId: row.id,
    direction: isOut ? 'out' : 'in',
    otherEmail,
    title: row.subject !== null && row.subject.length > 0 ? row.subject : buildPreview(body),
    preview: buildPreview(body),
    createdAt: row.createdAt.toISOString(),
    status: row.status,
  };
}

/**
 * 注册用户按编号查看详情。
 *
 * 与公共视图的差别只在 `isParticipant` 相关字段：参与者可看权限与往来入口，
 * 非参与者退化为单封只读（与匿名同等待遇）。
 */
export function mapMeLetterDetail(
  row: LetterWithUsers,
  currentEmail: string,
  permissions: LetterPermissions | null,
  attachments: LetterAttachmentView[] = [],
): MeLetterDetail {
  const normalizedCurrent = normalizeEmail(currentEmail);
  const isParticipant =
    normalizeEmail(resolveFromEmail(row)) === normalizedCurrent ||
    normalizeEmail(row.toEmail ?? '') === normalizedCurrent;
  const body = resolveBodyText(row);
  return {
    letterNo: row.letterNo ?? '',
    letterId: row.id,
    title: row.subject !== null && row.subject.length > 0 ? row.subject : buildPreview(body),
    fromEmail: resolveFromEmail(row),
    toEmail: row.toEmail ?? '',
    createdAt: row.createdAt.toISOString(),
    contentText: body,
    contentHtml: row.contentHtml,
    signature: row.signature,
    attachments,
    status: row.status,
    isParticipant,
    canViewThread: isParticipant,
    permissions: isParticipant ? permissions : null,
  };
}
