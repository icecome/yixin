/**
 * Prisma row → API DTO 映射（唯一对外序列化出口）。
 * - JSON 字段反序列化（etaSnapshot / payload）
 * - 时间一律 `toISOString()`
 * - preview 取 contentMd 前 120 字并去换行
 */
import {
  isEnvelopeType,
  isLetterStatus,
  type EtaBreakdownDto,
  type EtaResult,
  type LetterDetail,
  type LetterEventDto,
  type LetterSummary,
  type QuoteDto,
} from '@chisu/shared-types';
import type {
  Letter,
  LetterEvent,
  LetterVersion,
  User,
} from '@prisma/client';
import type { LetterPermissions } from '@chisu/shared-types';

export type LetterWithUsers = Letter & { sender: User; recipient: User };

const PREVIEW_LENGTH = 120;
const DEFAULT_QUOTE_EXCERPT_LENGTH = 200;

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
    preview: buildPreview(row.contentMd),
    sender: { id: row.sender.id, displayName: row.sender.displayName },
    recipient: { id: row.recipient.id, displayName: row.recipient.displayName },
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
    contentMd: row.contentMd,
    envelopeType: row.envelopeType !== null && isEnvelopeType(row.envelopeType) ? row.envelopeType : null,
    version: row.version,
    sender: { id: row.sender.id, displayName: row.sender.displayName, city: row.sender.city },
    recipient: {
      id: row.recipient.id,
      displayName: row.recipient.displayName,
      city: row.recipient.city,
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
