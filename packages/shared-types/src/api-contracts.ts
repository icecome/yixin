/**
 * 所有请求/响应 DTO 接口（前后端共用）。
 */
import type { BoxKind, EnvelopeType, LetterStatus } from './letter-status';
import type { LetterPermissions } from './permissions';
import type { LetterEventType } from './letter-events';

// ───────────────────────── 基础实体 ─────────────────────────

export interface UserBrief {
  id: string;
  displayName: string;
  city?: string | null;
}

export interface SlotUserBrief {
  id: string;
  displayName: string;
}

export interface DevUserDto {
  id: string;
  handle: string;
  displayName: string;
  city: string | null;
  country: string | null;
  timezone: string;
  isSystem: boolean;
}

export interface DevUsersResponse {
  items: DevUserDto[];
  authHint: string;
}

export interface EtaBreakdownDto {
  baseHours: number;
  baseReason: string;
  distanceHours: number;
  distanceReason: string;
  totalHours: number;
  formulaText: string;
  ruleVersion: string;
  envelopeExcluded: true;
}

export interface QuoteDto {
  sourceLetterId: string;
  excerpt: string;
}

export interface LetterSummary {
  id: string;
  box: BoxKind;
  status: LetterStatus;
  subject: string | null;
  preview: string;
  sender: SlotUserBrief;
  recipient: SlotUserBrief;
  etaAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  sentAt: string | null;
  recallDeadlineAt: string | null;
  rootLetterId: string | null;
  hasUnreadReply: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LetterDetail {
  id: string;
  status: LetterStatus;
  subject: string | null;
  contentMd: string;
  envelopeType: EnvelopeType | null;
  version: number;
  sender: UserBrief;
  recipient: UserBrief;
  replyToId: string | null;
  rootLetterId: string | null;
  quote: QuoteDto | null;
  etaAt: string | null;
  etaBreakdown: EtaBreakdownDto | null;
  recallDeadlineAt: string | null;
  sealedAt: string | null;
  sentAt: string | null;
  inTransitAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  repliedAt: string | null;
  recalledAt: string | null;
  permissions: LetterPermissions;
  createdAt: string;
  updatedAt: string;
}

export interface ListLettersResponse {
  items: LetterSummary[];
  nextCursor: string | null;
}

// ───────────────────────── 请求体 ─────────────────────────

export interface CreateLetterRequest {
  recipientId: string;
  subject?: string | null;
  contentMd?: string;
  envelopeType?: EnvelopeType | null;
  replyToId?: string | null;
}

export interface UpdateLetterRequest {
  expectedVersion: number;
  subject?: string | null;
  contentMd?: string;
  envelopeType?: EnvelopeType | null;
}

export interface SealLetterRequest {
  expectedVersion: number;
  envelopeType?: EnvelopeType | null;
}

export interface UnsealLetterRequest {
  expectedVersion?: number;
}

export interface SendLetterRequest {
  expectedVersion: number;
}

export interface RecallLetterRequest {
  // 服务端时间判定，客户端不传时间
}

export interface OpenLetterRequest {
  // 空
}

export interface ReplyLetterRequest {
  contentMd?: string;
  subject?: string | null;
  envelopeType?: EnvelopeType | null;
  quotedExcerpt?: string | null;
}

export interface ListLettersQuery {
  box: BoxKind;
  cursor?: string;
  limit?: number;
}

export interface ListEventsQuery {
  order?: 'asc' | 'desc';
  cursor?: string;
  limit?: number;
}

// ───────────────────────── 响应体 ─────────────────────────

export interface SealEtaDto {
  etaAt: string;
  breakdown: EtaBreakdownDto;
  recallWindowMinutes: number;
  recallDeadlineAt: string | null;
  effectiveRecallDeadlineAt: string | null;
  explainLines: string[];
}

export interface SealResponse {
  letter: LetterDetail;
  eta: SealEtaDto;
}

export interface SendDeliveryDto {
  jobId: string;
  runAt: string;
  recallDeadlineAt: string | null;
  recallCountdownSeconds: number;
  etaText: string;
}

export interface SendResponse {
  letter: LetterDetail;
  delivery: SendDeliveryDto;
}

export interface RecallResponse {
  letter: LetterDetail;
  restoredDraftVersion: number;
  recalledAt: string;
  message: string;
}

export interface OpenReceiptDto {
  letterId: string;
  readerId: string;
  openedAt: string;
  isFirstOpen: boolean;
}

export interface OpenResponse {
  letter: LetterDetail;
  receipt: OpenReceiptDto;
}

export interface ReplyResponse {
  letter: LetterDetail;
  sourceLetterId: string;
  threadId: string;
}

export interface LetterEventDto {
  id: string;
  type: LetterEventType | string;
  actor: SlotUserBrief | null;
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface ListEventsResponse {
  items: LetterEventDto[];
  nextCursor: string | null;
}

export interface ThreadResponse {
  threadId: string;
  items: LetterSummary[];
  myRole: 'sender' | 'recipient';
}

export interface HealthResponse {
  status: 'ok';
  now: string;
}

export interface DevPollerStateResponse {
  poller: 'running' | 'stopped';
}

export interface DevForceDeliverResponse {
  advanced: boolean;
  action: string;
}

export interface DevExpireRecallWindowResponse {
  recallDeadlineAt: string;
}

export interface DevResetResponse {
  ok: true;
}
