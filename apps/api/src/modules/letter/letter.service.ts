/**
 * 信件应用服务：编排所有业务动作。
 * 约定：每个方法第一个参数 letterId（除 create/list），第二个 dto，第三个 currentUser。
 * 所有写状态路径：assertTransition → 条件 updateMany；禁止无条件 update({status})。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Letter, Prisma, User } from '@prisma/client';
import { ulid } from 'ulid';
import {
  BoxKind,
  computeRecallDeadline,
  computeRecallCountdownSeconds,
  computeEffectiveRecallDeadline,
  EventKeyBuilder,
  ETA_RULE_VERSION,
  isLetterStatus,
  LetterEventType,
  type AuthUser,
  type EtaResult,
  type LetterDetail,
  type LetterStatus,
  type LetterSummary,
  type ListEventsResponse,
  type ListLettersResponse,
  type OpenResponse,
  type QuoteDto,
  type RecallResponse,
  type ReplyResponse,
  type SealResponse,
  type SendResponse,
  type ThreadResponse,
} from '@chisu/shared-types';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { ClockService } from '../../core/clock/clock.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PrismaRetryService } from '../../core/prisma/prisma-retry.service';
import { DomainError } from '../../core/errors/domain-error';
import { DeliveryJobRepo } from '../../modules/delivery/delivery-job.repo';
import { ADVANCE_SCHEDULER, type AdvanceScheduler } from '../delivery/advance-scheduler';
import type { CreateLetterDto } from './dto/create-letter.dto';
import type { UpdateLetterDto } from './dto/update-letter.dto';
import type { SealLetterDto } from './dto/seal-letter.dto';
import type { ReplyLetterDto } from './dto/reply-letter.dto';
import type { ListEventsQueryDto, ListLettersQueryDto } from './dto/list-letters.query';
import { LetterEventService } from './letter-event.service';
import { LetterEtaService } from './letter-eta.service';
import { LetterPermissionsService } from './letter-permissions.service';
import { LetterReceiptService } from './letter-receipt.service';
import { assertTransition } from './letter-state-machine';
import {
  buildQuote,
  buildQuoteBlockTemplate,
  mapLetterDetail,
  mapLetterEvent,
  mapLetterSummary,
  parseJson,
  toEtaBreakdown,
  type LetterWithUsers,
} from './letter.mapper';

export type PrismaTx = Prisma.TransactionClient;

interface CursorPayload {
  updatedAt: string;
  id: string;
}

const MAX_PREVIEW_SOURCE = 3000;

@Injectable()
export class LetterService {
  private readonly logger = new Logger(LetterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly retry: PrismaRetryService,
    private readonly events: LetterEventService,
    private readonly etaService: LetterEtaService,
    private readonly permissions: LetterPermissionsService,
    private readonly receipts: LetterReceiptService,
    private readonly jobs: DeliveryJobRepo,
    @Inject(ADVANCE_SCHEDULER)
    private readonly scheduler: AdvanceScheduler | null,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  // ═══════════════════════════ 工具 ═══════════════════════════

  private async findWithUsers(id: string): Promise<LetterWithUsers | null> {
    return this.prisma.letter.findUnique({ where: { id }, include: { sender: true, recipient: true } });
  }

  /** 可见性守卫：当事人；收件人在未送达时 404（不泄漏存在性）。 */
  private async loadVisibleLetter(id: string, user: AuthUser): Promise<LetterWithUsers> {
    const letter = await this.findWithUsers(id);
    if (letter === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    const isSender = letter.senderId === user.id;
    const isRecipient = letter.recipientId === user.id;
    if (!isSender && !isRecipient) {
      throw new DomainError('FORBIDDEN');
    }
    if (isRecipient && !isSender && letter.deliveredAt === null) {
      throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    }
    return letter;
  }

  private async buildDetail(row: LetterWithUsers, user: AuthUser): Promise<LetterDetail> {
    const now = this.clock.now();
    const permissions = this.permissions.compute({
      currentUserId: user.id,
      status: row.status,
      senderId: row.senderId,
      recipientId: row.recipientId,
      contentMd: row.contentMd,
      openedAt: row.openedAt,
      deliveredAt: row.deliveredAt,
      recallDeadlineAt: row.recallDeadlineAt,
      etaAt: row.etaAt,
      now,
    });
    const quote = await this.resolveQuote(row);
    return mapLetterDetail(row, { permissions, quote });
  }

  /** 回信的 quote：来源于原信内容 + excerpt（存在 snapshot 的 RECALL_RESTORE / reply 元数据里）。 */
  private async resolveQuote(row: Letter): Promise<QuoteDto | null> {
    if (row.replyToId === null) return null;
    const source = await this.prisma.letter.findUnique({ where: { id: row.replyToId } });
    if (source === null) return null;
    // 原文片段：取草稿 contentMd 的引用块首行，否则取原信前 200 字
    const quoteLine = row.contentMd
      .split(/\r?\n/)
      .find((line) => line.startsWith('> '));
    const excerpt = quoteLine
      ? quoteLine.replace(/^> /, '').trim()
      : source.contentMd.replace(/\s+/g, ' ').trim().slice(0, 200);
    return { sourceLetterId: source.id, excerpt };
  }

  private encodeCursor(row: Letter): string {
    const payload: CursorPayload = { updatedAt: row.updatedAt.toISOString(), id: row.id };
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  }

  private decodeCursor(cursor: string): CursorPayload {
    try {
      const raw = Buffer.from(cursor, 'base64').toString('utf8');
      const parsed = JSON.parse(raw) as CursorPayload;
      if (typeof parsed.updatedAt !== 'string' || typeof parsed.id !== 'string') {
        throw new Error('bad cursor');
      }
      return parsed;
    } catch {
      throw new DomainError('VALIDATION_ERROR', {
        message: '参数校验失败',
        details: { fields: [{ field: 'cursor', message: 'cursor 不合法' }] },
      });
    }
  }

  // ═══════════════════════════ 列表 ═══════════════════════════

  /**
   * 信箱列表（inbox / sent / drafts）。
   */
  async list(query: ListLettersQueryDto, user: AuthUser): Promise<ListLettersResponse> {
    const limit = query.limit ?? this.env.DEFAULT_LIST_LIMIT;
    const box = query.box;
    const baseWhere: Prisma.LetterWhereInput =
      box === BoxKind.INBOX
        ? {
            recipientId: user.id,
            deliveredAt: { not: null },
            status: { notIn: ['RECALLED', 'ARCHIVED'] },
            deletedAt: null,
          }
        : box === BoxKind.SENT
          ? { senderId: user.id, status: { notIn: ['DRAFT'] }, deletedAt: null }
          : { senderId: user.id, status: { in: ['DRAFT', 'SEALED'] }, deletedAt: null };

    const where: Prisma.LetterWhereInput =
      query.cursor !== undefined
        ? (() => {
            const cursor = this.decodeCursor(query.cursor);
            const cursorDate = new Date(cursor.updatedAt);
            return {
              AND: [
                baseWhere,
                {
                  OR: [
                    { updatedAt: { lt: cursorDate } },
                    { AND: [{ updatedAt: cursorDate }, { id: { lt: cursor.id } }] },
                  ],
                },
              ],
            };
          })()
        : baseWhere;

    const rows = await this.prisma.letter.findMany({
      where,
      include: { sender: true, recipient: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const pageRows = rows.slice(0, limit);
    const items: LetterSummary[] = [];
    const unreadCache = new Map<string, boolean>();
    for (const row of pageRows) {
      let hasUnreadReply = false;
      if (box === BoxKind.INBOX && row.recipientId !== null) {
        const rootId = row.rootLetterId ?? row.id;
        if (!unreadCache.has(rootId)) {
          const replies = await this.prisma.letter.count({
            where: {
              rootLetterId: rootId,
              senderId: row.recipientId,
              id: { not: row.id },
              status: { in: ['SENT', 'IN_TRANSIT', 'DELIVERED'] },
            },
          });
          unreadCache.set(rootId, replies > 0);
        }
        hasUnreadReply = unreadCache.get(rootId) ?? false;
      }
      items.push(mapLetterSummary(row, box, hasUnreadReply));
    }

    const nextCursor = rows.length > limit && pageRows.length > 0 ? this.encodeCursor(pageRows[pageRows.length - 1]) : null;
    return { items, nextCursor };
  }

  // ═══════════════════════════ 详情 ═══════════════════════════

  async getDetail(letterId: string, user: AuthUser): Promise<LetterDetail> {
    const row = await this.loadVisibleLetter(letterId, user);
    return this.buildDetail(row, user);
  }

  // ═══════════════════════════ 创建草稿 ═══════════════════════════

  async create(dto: CreateLetterDto, user: AuthUser): Promise<LetterDetail> {
    const now = this.clock.now();
    if (dto.recipientId === user.id) {
      throw new DomainError('SELF_LETTER_FORBIDDEN');
    }
    const recipient = await this.prisma.user.findUnique({ where: { id: dto.recipientId } });
    if (recipient === null || recipient.status !== 'ACTIVE') {
      throw new DomainError('RECIPIENT_NOT_FOUND');
    }

    let rootLetterId: string | null = null;
    let quote: QuoteDto | null = null;
    if (dto.replyToId !== null && dto.replyToId !== undefined) {
      const source = await this.prisma.letter.findUnique({ where: { id: dto.replyToId } });
      if (source === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
      if (source.recipientId !== user.id) {
        throw new DomainError('FORBIDDEN');
      }
      if (source.deliveredAt === null) {
        throw new DomainError('LETTER_NOT_DELIVERED');
      }
      if (dto.recipientId !== source.senderId) {
        throw new DomainError('VALIDATION_ERROR', {
          message: '参数校验失败',
          details: { fields: [{ field: 'recipientId', message: '回信收件人必须是原信寄件人' }] },
        });
      }
      rootLetterId = source.rootLetterId ?? source.id;
      quote = buildQuote(source.id, source.contentMd, null);
    }

    const id = ulid();
    const contentMd =
      dto.contentMd !== undefined && dto.contentMd.length > 0
        ? dto.contentMd
        : dto.replyToId !== null && dto.replyToId !== undefined && quote !== null
          ? buildQuoteBlockTemplate(quote.excerpt)
          : '';

    const created = await this.prisma.$transaction(async (tx) => {
      const letter = await tx.letter.create({
        data: {
          id,
          senderId: user.id,
          recipientId: dto.recipientId,
          replyToId: dto.replyToId ?? null,
          rootLetterId,
          subject: dto.subject ?? null,
          contentMd,
          status: 'DRAFT',
          version: 1,
          envelopeType: dto.envelopeType ?? null,
          createdAt: now,
          updatedAt: now,
        },
        include: { sender: true, recipient: true },
      });
      await this.events.emit(
        {
          letterId: id,
          type: LetterEventType.LETTER_CREATED,
          actorId: user.id,
          eventKey: EventKeyBuilder.letterCreated(id),
          payload: { actorRole: 'sender' },
          occurredAt: now,
        },
        tx,
      );
      if (dto.replyToId !== null && dto.replyToId !== undefined) {
        await this.events.emit(
          {
            letterId: id,
            type: LetterEventType.LETTER_REPLY_DRAFTED,
            actorId: user.id,
            eventKey: EventKeyBuilder.letterReplyDrafted(id),
            payload: { sourceLetterId: dto.replyToId },
            occurredAt: now,
          },
          tx,
        );
      }
      return letter;
    });

    return this.buildDetail(created, user);
  }

  // ═══════════════════════════ PATCH 自动保存 ═══════════════════════════

  async updateDraft(letterId: string, dto: UpdateLetterDto, user: AuthUser): Promise<LetterDetail> {
    const now = this.clock.now();
    const current = await this.findWithUsers(letterId);
    if (current === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    if (current.senderId !== user.id) throw new DomainError('FORBIDDEN');

    const status: LetterStatus = isLetterStatus(current.status) ? current.status : 'DRAFT';
    const guard = assertTransition(status, 'DRAFT', 'PATCH', {
      actorId: user.id,
      senderId: current.senderId,
      recipientId: current.recipientId,
      currentVersion: current.version,
      expectedVersion: dto.expectedVersion,
      openedAt: current.openedAt,
      deliveredAt: current.deliveredAt,
      contentLength: current.contentMd.length,
      now,
    });
    if (!guard.ok) {
      if (guard.code === 'VERSION_CONFLICT') {
        const latest = await this.buildDetail(current, user);
        throw new DomainError('VERSION_CONFLICT', { details: { latest } });
      }
      if (guard.code === 'INVALID_STATE_TRANSITION') {
        throw DomainError.invalidTransition(guard.message, guard.reason ?? 'STATE', current.status);
      }
      throw new DomainError(guard.code, { message: guard.message, httpStatus: guard.httpStatus });
    }

    const patch: Prisma.LetterUpdateManyMutationInput = { version: { increment: 1 }, updatedAt: now };
    if (dto.subject !== undefined) patch.subject = dto.subject;
    if (dto.contentMd !== undefined) patch.contentMd = dto.contentMd;
    if (dto.envelopeType !== undefined) patch.envelopeType = dto.envelopeType;

    const result = await this.prisma.letter.updateMany({
      where: { id: letterId, version: dto.expectedVersion, senderId: user.id, status: 'DRAFT' },
      data: patch,
    });

    if (result.count === 0) {
      // 并发：重读后分类
      const latestRow = await this.findWithUsers(letterId);
      if (latestRow === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
      if (latestRow.version !== dto.expectedVersion) {
        const latest = await this.buildDetail(latestRow, user);
        throw new DomainError('VERSION_CONFLICT', { details: { latest } });
      }
      throw DomainError.invalidTransition('当前状态不可编辑', 'STATE', latestRow.status);
    }

    const updated = await this.findWithUsers(letterId);
    if (updated === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    return this.buildDetail(updated, user);
  }

  // ═══════════════════════════ 封装 ═══════════════════════════

  async seal(letterId: string, dto: SealLetterDto, user: AuthUser): Promise<SealResponse> {
    const now = this.clock.now();
    const current = await this.findWithUsers(letterId);
    if (current === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });

    // X2 取舍：重复 seal（已 SEALED 且 version 匹配）→ 200 幂等返回当前资源
    if (current.status === 'SEALED' && current.version === dto.expectedVersion && current.senderId === user.id) {
      return this.buildSealResponse(current, user);
    }

    const status: LetterStatus = isLetterStatus(current.status) ? current.status : 'DRAFT';
    const guard = assertTransition(status, 'SEALED', 'SEAL', {
      actorId: user.id,
      senderId: current.senderId,
      recipientId: current.recipientId,
      currentVersion: current.version,
      expectedVersion: dto.expectedVersion,
      openedAt: current.openedAt,
      deliveredAt: current.deliveredAt,
      contentLength: current.contentMd.trim().length,
      now,
    });
    if (!guard.ok) {
      if (guard.code === 'VERSION_CONFLICT') {
        const latest = await this.buildDetail(current, user);
        throw new DomainError('VERSION_CONFLICT', { details: { latest } });
      }
      if (guard.code === 'INVALID_STATE_TRANSITION') {
        throw DomainError.invalidTransition(guard.message, guard.reason ?? 'STATE', current.status);
      }
      throw new DomainError(guard.code, { message: guard.message, httpStatus: guard.httpStatus });
    }

    const etaPreview = await this.etaService.previewByLetter(letterId);
    const etaResult: EtaResult = etaPreview.result;
    const etaAt = new Date(etaResult.etaAt);
    const envelopeType = dto.envelopeType !== undefined ? dto.envelopeType : current.envelopeType;
    const nextVersion = current.version + 1;

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.letter.updateMany({
        where: { id: letterId, version: dto.expectedVersion, status: 'DRAFT', senderId: user.id },
        data: {
          status: 'SEALED',
          sealedAt: now,
          etaAt,
          etaSnapshot: JSON.stringify(etaResult),
          deliveryRuleSnapshot: JSON.stringify(this.etaService.ruleSnapshot()),
          envelopeType: envelopeType ?? null,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      if (result.count === 0) {
        throw new DomainError('VERSION_CONFLICT', { message: '草稿已被其他窗口修改' });
      }
      await tx.letterVersion.create({
        data: {
          id: ulid(),
          letterId,
          version: nextVersion,
          subject: current.subject,
          contentMd: current.contentMd,
          envelopeType: envelopeType ?? null,
          reason: 'SEAL',
          createdAt: now,
        },
      });
      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_SEALED,
          actorId: user.id,
          eventKey: EventKeyBuilder.letterSealed(letterId),
          payload: { from: 'DRAFT', to: 'SEALED', etaRuleVersion: ETA_RULE_VERSION },
          occurredAt: now,
        },
        tx,
      );
      return tx.letter.findUniqueOrThrow({ where: { id: letterId }, include: { sender: true, recipient: true } });
    });

    return this.buildSealResponse(updated, user, etaPreview.result);
  }

  private async buildSealResponse(
    row: LetterWithUsers,
    user: AuthUser,
    etaResult?: EtaResult,
  ): Promise<SealResponse> {
    const detail = await this.buildDetail(row, user);
    const stored = etaResult ?? parseJson<EtaResult>(row.etaSnapshot);
    const fallback: EtaResult = {
      etaAt: row.etaAt ? row.etaAt.toISOString() : new Date().toISOString(),
      baseHours: 0,
      baseReason: '—',
      distanceHours: 0,
      distanceReason: '—',
      totalHours: 0,
      totalSeconds: 0,
      formulaText: '—',
      ruleVersion: ETA_RULE_VERSION,
      envelopeExcluded: true,
      explainLines: [],
    };
    const eta = stored ?? fallback;
    const etaAtDate = row.etaAt ?? new Date(eta.etaAt);
    // seal 阶段尚未寄出，recallDeadline 以「寄出时刻 + W」预估展示。
    // 必须走 ClockService（全库单一时间源），否则压缩时钟下展示值会偏移。
    const previewSentAt = this.clock.now();
    const estimatedDeadline = computeRecallDeadline(previewSentAt, this.env.RECALL_WINDOW_MS);
    return {
      letter: detail,
      eta: {
        etaAt: eta.etaAt,
        breakdown: toEtaBreakdown(eta) ?? {
          baseHours: eta.baseHours,
          baseReason: eta.baseReason,
          distanceHours: eta.distanceHours,
          distanceReason: eta.distanceReason,
          totalHours: eta.totalHours,
          formulaText: eta.formulaText,
          ruleVersion: eta.ruleVersion,
          envelopeExcluded: true,
        },
        recallWindowMinutes: Math.round(this.env.RECALL_WINDOW_MS / 60000),
        recallDeadlineAt: row.recallDeadlineAt ? row.recallDeadlineAt.toISOString() : estimatedDeadline.toISOString(),
        effectiveRecallDeadlineAt: computeEffectiveRecallDeadline(estimatedDeadline, etaAtDate).toISOString(),
        explainLines: eta.explainLines,
      },
    };
  }

  // ═══════════════════════════ 退回编辑 ═══════════════════════════

  async unseal(letterId: string, user: AuthUser): Promise<LetterDetail> {
    const now = this.clock.now();
    const current = await this.findWithUsers(letterId);
    if (current === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    const status: LetterStatus = isLetterStatus(current.status) ? current.status : 'DRAFT';
    const guard = assertTransition(status, 'DRAFT', 'UNSEAL', {
      actorId: user.id,
      senderId: current.senderId,
      recipientId: current.recipientId,
      currentVersion: current.version,
      openedAt: current.openedAt,
      deliveredAt: current.deliveredAt,
      contentLength: current.contentMd.length,
      now,
    });
    if (!guard.ok) {
      if (guard.code === 'INVALID_STATE_TRANSITION') {
        throw DomainError.invalidTransition(guard.message, guard.reason ?? 'STATE', current.status);
      }
      throw new DomainError(guard.code, { message: guard.message, httpStatus: guard.httpStatus });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.letter.updateMany({
        where: { id: letterId, status: 'SEALED', senderId: user.id },
        data: { status: 'DRAFT', etaSnapshot: null, etaAt: null, version: { increment: 1 }, updatedAt: now },
      });
      if (result.count === 0) {
        throw DomainError.invalidTransition('已寄出的信件不可退回编辑', 'STATE', 'SEALED');
      }
      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_UNSEALED,
          actorId: user.id,
          eventKey: EventKeyBuilder.letterUnsealed(letterId),
          payload: { from: 'SEALED', to: 'DRAFT' },
          occurredAt: now,
        },
        tx,
      );
      return tx.letter.findUniqueOrThrow({ where: { id: letterId }, include: { sender: true, recipient: true } });
    });
    return this.buildDetail(updated, user);
  }

  // ═══════════════════════════ 寄出 ═══════════════════════════

  async send(letterId: string, expectedVersion: number, user: AuthUser): Promise<SendResponse> {
    const now = this.clock.now();
    const current = await this.findWithUsers(letterId);
    if (current === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    if (current.senderId !== user.id) throw new DomainError('FORBIDDEN');

    const status: LetterStatus = isLetterStatus(current.status) ? current.status : 'DRAFT';

    // send 幂等：已寄出过 → 200 当前资源，不报错、不改状态、不重复写事件
    const sentStatuses: LetterStatus[] = ['SENT', 'IN_TRANSIT', 'DELIVERED', 'OPENED', 'REPLIED'];
    if (sentStatuses.includes(status)) {
      return this.buildSendResponse(current, user);
    }

    const guard = assertTransition(status, 'SENT', 'SEND', {
      actorId: user.id,
      senderId: current.senderId,
      recipientId: current.recipientId,
      currentVersion: current.version,
      expectedVersion,
      openedAt: current.openedAt,
      deliveredAt: current.deliveredAt,
      contentLength: current.contentMd.trim().length,
      now,
    });
    if (!guard.ok) {
      if (guard.code === 'VERSION_CONFLICT') {
        const latest = await this.buildDetail(current, user);
        throw new DomainError('VERSION_CONFLICT', { details: { latest } });
      }
      if (guard.code === 'INVALID_STATE_TRANSITION') {
        throw DomainError.invalidTransition(guard.message, guard.reason ?? 'STATE', current.status);
      }
      throw new DomainError(guard.code, { message: guard.message, httpStatus: guard.httpStatus });
    }
    if (current.etaAt === null) {
      // 未封装（无 ETA 快照）→ 请先封装
      throw DomainError.invalidTransition('请先封装信件', 'NOT_SEALED', current.status);
    }

    const etaResult = parseJson<EtaResult>(current.etaSnapshot);
    const etaAt = current.etaAt; // 用封装时快照，不重算
    const recallDeadlineAt = computeRecallDeadline(now, this.env.RECALL_WINDOW_MS);

    const result = await this.prisma.$transaction(async (tx) => {
      const moved = await tx.letter.updateMany({
        where: { id: letterId, version: expectedVersion, status: 'SEALED', senderId: user.id },
        data: {
          status: 'SENT',
          sentAt: now,
          recallDeadlineAt,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      if (moved.count === 0) {
        throw new DomainError('VERSION_CONFLICT', { message: '草稿已被其他窗口修改' });
      }
      const job = await this.jobs.upsertPending(letterId, etaAt, tx);
      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_SENT,
          actorId: user.id,
          eventKey: EventKeyBuilder.letterSent(letterId),
          payload: { jobId: job.id, from: 'SEALED', to: 'SENT' },
          occurredAt: now,
        },
        tx,
      );

      // 回信寄出 → 原信 DELIVERED/OPENED → REPLIED（副作用）
      if (current.replyToId !== null) {
        const source = await tx.letter.findUnique({ where: { id: current.replyToId } });
        if (source !== null && (source.status === 'OPENED' || source.status === 'DELIVERED')) {
          const from = source.status as 'OPENED' | 'DELIVERED';
          const repGuard = assertTransition(from, 'REPLIED', 'REPLY_SENT', {
            actorId: source.recipientId ?? '',
            senderId: source.senderId,
            recipientId: source.recipientId,
            currentVersion: source.version,
            openedAt: source.openedAt,
            deliveredAt: source.deliveredAt,
            contentLength: source.contentMd.length,
            now,
          });
          if (repGuard.ok) {
            const rep = await tx.letter.updateMany({
              where: { id: source.id, status: from, repliedAt: null },
              data: { status: 'REPLIED', repliedAt: now, version: { increment: 1 } },
            });
            if (rep.count === 1) {
              await this.events.emit(
                {
                  letterId: source.id,
                  type: LetterEventType.LETTER_REPLIED,
                  actorId: source.recipientId,
                  eventKey: EventKeyBuilder.letterReplied(source.id),
                  payload: { replyLetterId: letterId, from, to: 'REPLIED' },
                  occurredAt: now,
                },
                tx,
              );
            }
          }
        }
      }

      return tx.letter.findUniqueOrThrow({ where: { id: letterId }, include: { sender: true, recipient: true } });
    });

    // 触发 poller 立即扫一次（减少 1s 延迟，失败不影响主流程）
    void this.scheduler?.wake().catch((error: unknown) => {
      this.logger.warn(`poller wake 失败：${String(error)}`);
    });

    const detail = await this.buildDetail(result, user);
    const job = await this.jobs.findByLetterId(letterId);
    const etaText = etaResult
      ? `预计 ${formatEtaChinese(etaAt)} 送达（${etaResult.baseReason} ${etaResult.baseHours}h + ${etaResult.distanceReason} ${etaResult.distanceHours}h）`
      : `预计 ${formatEtaChinese(etaAt)} 送达`;
    const countdown = computeRecallCountdownSeconds(recallDeadlineAt, etaAt, this.clock.now());
    return {
      letter: detail,
      delivery: {
        jobId: job?.id ?? '',
        runAt: (job?.runAt ?? etaAt).toISOString(),
        recallDeadlineAt: recallDeadlineAt.toISOString(),
        recallCountdownSeconds: countdown,
        etaText,
      },
    };
  }

  private async buildSendResponse(row: LetterWithUsers, user: AuthUser): Promise<SendResponse> {
    const detail = await this.buildDetail(row, user);
    const job = await this.jobs.findByLetterId(row.id);
    const eta = parseJson<EtaResult>(row.etaSnapshot);
    const etaAt = row.etaAt ?? job?.runAt ?? this.clock.now();
    const countdown = computeRecallCountdownSeconds(row.recallDeadlineAt, row.etaAt, this.clock.now());
    const etaText =
      eta !== null
        ? `预计 ${formatEtaChinese(etaAt)} 送达（${eta.baseReason} ${eta.baseHours}h + ${eta.distanceReason} ${eta.distanceHours}h）`
        : `预计 ${formatEtaChinese(etaAt)} 送达`;
    return {
      letter: detail,
      delivery: {
        jobId: job?.id ?? '',
        runAt: (job?.runAt ?? etaAt).toISOString(),
        recallDeadlineAt: row.recallDeadlineAt ? row.recallDeadlineAt.toISOString() : (job?.runAt ?? etaAt).toISOString(),
        recallCountdownSeconds: countdown,
        etaText,
      },
    };
  }

  // ═══════════════════════════ 撤回 ═══════════════════════════

  /**
   * 撤回（严格按 §4.2 判定顺序 1→8；单事务，无「半撤回」）。
   */
  async recall(letterId: string, user: AuthUser): Promise<RecallResponse> {
    return this.retry.withRetry(() => this.recallOnce(letterId, user), `recall(${letterId})`);
  }

  private async recallOnce(letterId: string, user: AuthUser, isRetryAfterConflict = false): Promise<RecallResponse> {
    const now = this.clock.now();

    // 步骤 1：存在 + 当事人
    const current = await this.prisma.letter.findUnique({ where: { id: letterId } });
    if (current === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    const isParty = current.senderId === user.id || current.recipientId === user.id;
    if (!isParty) throw new DomainError('FORBIDDEN');
    // 步骤 2：只有寄件人
    if (current.senderId !== user.id) throw new DomainError('FORBIDDEN');

    // 步骤 3/4：事实优先（openedAt 必须先于 deliveredAt）
    const factError = this.evaluateRecallFacts(current);
    if (factError !== null) throw factError;

    // 步骤 6：窗口判定（<=，t==deadline 允许）
    if (current.recallDeadlineAt === null || now.getTime() > current.recallDeadlineAt.getTime()) {
      throw new DomainError('RECALL_WINDOW_EXPIRED');
    }

    const previousVersion = current.version;
    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        // 步骤 7：条件更新 letter
        const recalled = await tx.letter.updateMany({
          where: {
            id: letterId,
            status: { in: ['SENT', 'IN_TRANSIT'] },
            deliveredAt: null,
            openedAt: null,
          },
          data: { status: 'RECALLED', recalledAt: now, version: { increment: 1 }, updatedAt: now },
        });
        if (recalled.count === 0) {
          return { ok: false as const, reason: 'contended' };
        }
        // 步骤 8：取消 job
        const cancelled = await tx.deliveryJob.updateMany({
          where: { letterId, status: { in: ['PENDING', 'ACTIVE'] } },
          data: { status: 'CANCELLED', finishedAt: now },
        });
        if (cancelled.count === 0) {
          const job = await tx.deliveryJob.findUnique({ where: { letterId } });
          if (job !== null && job.status === 'DONE') {
            return { ok: false as const, reason: 'delivered' };
          }
          // 无 job（理论不可能）或已 CANCELLED：继续
        }

        // 步骤 4（服务端）：读最近 SEAL 快照 → 追加 RECALL_RESTORE
        const lastSeal = await tx.letterVersion.findFirst({
          where: { letterId, reason: 'SEAL' },
          orderBy: { version: 'desc' },
        });
        const restoredVersion = previousVersion + 1;
        await tx.letterVersion.create({
          data: {
            id: ulid(),
            letterId,
            version: restoredVersion,
            subject: lastSeal?.subject ?? current.subject,
            contentMd: lastSeal?.contentMd ?? current.contentMd,
            envelopeType: lastSeal?.envelopeType ?? current.envelopeType,
            reason: 'RECALL_RESTORE',
            createdAt: now,
          },
        });
        await this.events.emit(
          {
            letterId,
            type: LetterEventType.LETTER_RECALLED,
            actorId: user.id,
            eventKey: EventKeyBuilder.letterRecalled(letterId),
            payload: { actorRole: 'sender', restoredVersion },
            occurredAt: now,
          },
          tx,
        );
        const fresh = await tx.letter.findUniqueOrThrow({ where: { id: letterId }, include: { sender: true, recipient: true } });
        return { ok: true as const, restoredVersion, letter: fresh };
      });

      if (!outcome.ok) {
        // 条件更新失败 → 重判一次（最多 1 次）
        if (isRetryAfterConflict) {
          const reread = await this.prisma.letter.findUnique({ where: { id: letterId } });
          const reErr = reread === null ? new DomainError('NOT_FOUND', { message: '信件不存在' }) : this.evaluateRecallFacts(reread);
          throw reErr ?? DomainError.invalidTransition('信件当前状态不可撤回', 'STATE', reread?.status);
        }
        return this.recallOnce(letterId, user, true);
      }

      const detail = await this.buildDetail(outcome.letter, user);
      return {
        letter: detail,
        restoredDraftVersion: outcome.restoredVersion,
        recalledAt: now.toISOString(),
        message: '信件已撤回，内容已回到草稿',
      };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw error;
    }
  }

  /**
   * 撤回事实判定（步骤 3/4/5）。返回 null 表示通过。
   */
  private evaluateRecallFacts(letter: Letter): DomainError | null {
    if (letter.openedAt !== null) {
      return DomainError.invalidTransition('对方已拆阅，无法撤回', 'OPENED', letter.status);
    }
    if (letter.deliveredAt !== null) {
      return DomainError.invalidTransition('信件已送达，无法撤回', 'DELIVERED', letter.status);
    }
    if (letter.status !== 'SENT' && letter.status !== 'IN_TRANSIT') {
      return DomainError.invalidTransition('信件当前状态不可撤回', 'STATE', letter.status);
    }
    return null;
  }

  // ═══════════════════════════ 拆阅 ═══════════════════════════

  async open(letterId: string, user: AuthUser): Promise<OpenResponse> {
    const now = this.clock.now();
    const result = await this.receipts.open(letterId, user.id, now);
    const row = await this.findWithUsers(letterId);
    if (row === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    const detail = await this.buildDetail(row, user);
    return {
      letter: detail,
      receipt: {
        letterId,
        readerId: result.readerId,
        openedAt: result.openedAt.toISOString(),
        isFirstOpen: result.isFirstOpen,
      },
    };
  }

  // ═══════════════════════════ 带引用回信 ═══════════════════════════

  async reply(letterId: string, dto: ReplyLetterDto, user: AuthUser): Promise<ReplyResponse> {
    const now = this.clock.now();
    const source = await this.prisma.letter.findUnique({ where: { id: letterId } });
    if (source === null) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    if (source.recipientId !== user.id) throw new DomainError('FORBIDDEN');
    if (source.status === 'RECALLED') {
      throw DomainError.invalidTransition('原信已撤回，无法回信', 'STATE', source.status);
    }
    if (source.openedAt === null) {
      throw DomainError.invalidTransition('请先拆阅来信再回信', 'STATE', source.status);
    }

    const threadId = source.rootLetterId ?? source.id;
    const excerpt = dto.quotedExcerpt !== null && dto.quotedExcerpt !== undefined && dto.quotedExcerpt.trim().length > 0
      ? dto.quotedExcerpt.trim()
      : source.contentMd.replace(/\s+/g, ' ').trim().slice(0, 200);
    const quote: QuoteDto = { sourceLetterId: source.id, excerpt };
    const contentMd =
      dto.contentMd !== undefined && dto.contentMd.length > 0
        ? dto.contentMd
        : buildQuoteBlockTemplate(quote.excerpt);
    const subject = dto.subject !== undefined && dto.subject !== null && dto.subject.length > 0
      ? dto.subject
      : source.subject ? `Re: ${source.subject}` : null;

    const newId = ulid();
    const created = await this.prisma.$transaction(async (tx) => {
      const letter = await tx.letter.create({
        data: {
          id: newId,
          senderId: user.id,
          recipientId: source.senderId,
          replyToId: source.id,
          rootLetterId: threadId,
          subject,
          contentMd,
          status: 'DRAFT',
          version: 1,
          envelopeType: dto.envelopeType ?? null,
          createdAt: now,
          updatedAt: now,
        },
        include: { sender: true, recipient: true },
      });
      await this.events.emit(
        {
          letterId: newId,
          type: LetterEventType.LETTER_CREATED,
          actorId: user.id,
          eventKey: EventKeyBuilder.letterCreated(newId),
          payload: { actorRole: 'sender', replyToId: source.id },
          occurredAt: now,
        },
        tx,
      );
      await this.events.emit(
        {
          letterId: newId,
          type: LetterEventType.LETTER_REPLY_DRAFTED,
          actorId: user.id,
          eventKey: EventKeyBuilder.letterReplyDrafted(newId),
          payload: { sourceLetterId: source.id },
          occurredAt: now,
        },
        tx,
      );
      return letter;
    });

    const detail = await this.buildDetail(created, user);
    return { letter: detail, sourceLetterId: source.id, threadId };
  }

  // ═══════════════════════════ 事件轨迹 ═══════════════════════════

  async listEvents(letterId: string, query: ListEventsQueryDto, user: AuthUser): Promise<ListEventsResponse> {
    await this.loadVisibleLetter(letterId, user);
    const limit = query.limit ?? 50;
    const order = query.order ?? 'asc';
    const rows = await this.prisma.letterEvent.findMany({
      where: { letterId },
      include: { actor: true },
      orderBy: [{ occurredAt: order }, { id: order }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map(mapLetterEvent),
      nextCursor: rows.length > limit && page.length > 0 ? page[page.length - 1].id : null,
    };
  }

  // ═══════════════════════════ 对话串 ═══════════════════════════

  async getThread(letterId: string, user: AuthUser): Promise<ThreadResponse> {
    const row = await this.loadVisibleLetter(letterId, user);
    const threadId = row.rootLetterId ?? row.id;
    const items = await this.prisma.letter.findMany({
      where: {
        OR: [{ id: threadId }, { rootLetterId: threadId }],
        AND: [
          { OR: [{ senderId: user.id }, { recipientId: user.id }] },
          { deletedAt: null },
        ],
      },
      include: { sender: true, recipient: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const myRole: 'sender' | 'recipient' = row.senderId === user.id ? 'sender' : 'recipient';
    return {
      threadId,
      items: items.map((item) => mapLetterSummary(item, item.senderId === user.id ? 'sent' : 'inbox', false)),
      myRole,
    };
  }

  // ═══════════════════════════ dev 辅助 ═══════════════════════════

  /** dev：把 recallDeadlineAt 回填到 now - 1s（构造超窗场景）。 */
  async expireRecallWindow(letterId: string): Promise<Date> {
    const now = this.clock.now();
    const deadline = new Date(now.getTime() - 1000);
    const result = await this.prisma.letter.updateMany({
      where: { id: letterId },
      data: { recallDeadlineAt: deadline, updatedAt: now },
    });
    if (result.count === 0) throw new DomainError('NOT_FOUND', { message: '信件不存在' });
    return deadline;
  }

  /** 供 dev / 测试读取原始行。 */
  async findRaw(letterId: string): Promise<Letter | null> {
    return this.prisma.letter.findUnique({ where: { id: letterId } });
  }
}

/** 把 Date 格式化为「12月5日 17:00」（本地时区展示用的简化版，UTC 口径）。 */
export function formatEtaChinese(date: Date): string {
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${month}月${day}日 ${hh}:${mm}`;
}

export type { User };
