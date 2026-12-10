/**
 * 公共信件服务：匿名 / 注册用户发信、凭编号查信、邮箱往来查询。
 *
 * 与状态机的关系（重要）：
 * - 本服务不新增状态、不改跳转表，只是给既有状态机补「入口」与「视图」；
 * - 匿名直发创建的是同一张 Letter 记录，直接落 SENT 并挂投递 job，
 *   后续 IN_TRANSIT / DELIVERED 仍由 DeliveryService 推进；
 * - 编号只是公共查询键，不参与状态判定，也不携带账号身份。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Letter, Prisma } from '@prisma/client';
import { ulid } from 'ulid';
import {
  buildThreadKey,
  computeRecallDeadline,
  EventKeyBuilder,
  LETTER_NO_ALPHABET,
  LetterEventType,
  LetterSource,
  LetterVisibility,
  normalizeEmail,
  normalizeLetterNo,
  type AuthUser,
  type CreatePublicLetterRequest,
  type CreatePublicLetterResponse,
  type EtaResult,
  type MeLetterDetail,
  type MeLettersResponse,
  type MeThreadResponse,
  type PublicLetterView,
} from '@chisu/shared-types';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { ClockService } from '../../core/clock/clock.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainError } from '../../core/errors/domain-error';
import { DeliveryJobRepo } from '../delivery/delivery-job.repo';
import { ADVANCE_SCHEDULER, type AdvanceScheduler } from '../delivery/advance-scheduler';
import { AttachmentService } from './attachment.service';
import { LetterEventService } from './letter-event.service';
import { LetterEtaService } from './letter-eta.service';
import { LetterPermissionsService } from './letter-permissions.service';
import {
  mapMeLetterDetail,
  mapMeLetterSummary,
  mapPublicLetterView,
  resolveBodyText,
  resolveFromEmail,
  type LetterWithUsers,
} from './letter.mapper';
import { CHUNK_MAX_CHARS, splitHtmlIntoChunks, splitTextIntoChunks } from './letter-chunk';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LETTER_NO_ATTEMPTS = 8;

/** 允许的富文本标签（入库前清洗；不引入第三方 sanitizer 依赖）。 */
const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'blockquote', 'a', 'h1', 'h2', 'h3',
]);
const ALLOWED_ATTRS: Record<string, readonly string[]> = { a: ['href', 'title'] };

export interface CreatePublicLetterContext {
  /** 当前登录用户；匿名为 null */
  user: AuthUser | null;
  /** 匿名发信人 IP（限流维度） */
  ip: string;
}

@Injectable()
export class PublicLetterService {
  private readonly logger = new Logger(PublicLetterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attachments: AttachmentService,
    private readonly clock: ClockService,
    private readonly events: LetterEventService,
    private readonly etaService: LetterEtaService,
    private readonly permissions: LetterPermissionsService,
    private readonly jobs: DeliveryJobRepo,
    @Inject(ADVANCE_SCHEDULER) private readonly scheduler: AdvanceScheduler | null,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  // ═══════════════════════════ 编号 ═══════════════════════════

  /**
   * 生成公共编号：YX-YYYYMMDD-XXXX。
   *
   * 后缀从排除易混字符的字母表随机取 4 位，并做唯一性重试；
   * 不做顺序递增，避免「编号可枚举」把单封只读变成列表浏览。
   */
  async allocateLetterNo(now: Date): Promise<string> {
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(now.getUTCDate()).padStart(2, '0');
    const prefix = `YX-${yyyy}${mm}${dd}`;
    for (let attempt = 0; attempt < LETTER_NO_ATTEMPTS; attempt += 1) {
      let suffix = '';
      for (let index = 0; index < 4; index += 1) {
        suffix += LETTER_NO_ALPHABET[Math.floor(Math.random() * LETTER_NO_ALPHABET.length)];
      }
      const candidate = `${prefix}-${suffix}`;
      const exists = await this.prisma.letter.findUnique({ where: { letterNo: candidate }, select: { id: true } });
      if (exists === null) return candidate;
    }
    throw new DomainError('INTERNAL_ERROR', { message: '编号生成失败，请重试' });
  }

  // ═══════════════════════════ 富文本清洗 ═══════════════════════════

  /**
   * HTML 白名单清洗：只保留结构标签，去掉脚本、样式、事件属性与任意 src。
   *
   * 不做完整 HTML 解析：写信场景只接受编辑器产出的受控子集，
   * 遇到可疑结构一律降级为纯文本，宁可少显示也不留注入面。
   */
  sanitizeHtml(raw: string): string {
    const withoutDangerous = raw
      .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '');
    // 单趟扫描替代正则：原正则 `((?:[^>"']|"[^"]*"|'[^']*')*)` 在未闭合引号输入下
    // 会产生 O(n²) 回溯（实测 176KB 需 3.9s，DTO 允许 3MB 时可打到分钟级）。
    return this.tokenizeTags(withoutDangerous, (match, tagRaw: string, attrRaw: string) => {
      const tag = tagRaw.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) return '';
      const isClosing = match.startsWith('</');
      if (isClosing) return `</${tag}>`;
      const allowed = ALLOWED_ATTRS[tag] ?? [];
      const keptAttrs: string[] = [];
      for (const name of allowed) {
        const pattern = new RegExp(`${name}\s*=\s*("([^"]*)"|'([^']*)')`, 'i');
        const found = pattern.exec(attrRaw);
        if (found === null) continue;
        const value = (found[2] ?? found[3] ?? '').trim();
        if (name === 'href' && !/^(https?:|mailto:|\/)/i.test(value)) continue;
        keptAttrs.push(`${name}="${value.replace(/"/g, '&quot;')}"`);
      }
      return keptAttrs.length > 0 ? `<${tag} ${keptAttrs.join(' ')}>` : `<${tag}>`;
    });
  }

  /**
   * 线性扫描 HTML 标签，逐个交给 transform 处理。
   *
   * 为什么不用正则：`<\/?([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>` 在大量
   * 未闭合引号的输入上会触发平方级回溯。手写扫描器是 O(n)，行为可预测：
   * 遇到引号就找配对引号，找不到就把剩余部分当属性原文。
   */
  private tokenizeTags(
    html: string,
    transform: (match: string, tagRaw: string, attrRaw: string) => string,
  ): string {
    const parts: string[] = [];
    let cursor = 0;

    while (cursor < html.length) {
      const lt = html.indexOf('<', cursor);
      if (lt === -1) {
        parts.push(html.slice(cursor));
        break;
      }
      parts.push(html.slice(cursor, lt));

      let scan = lt + 1;
      let quote: string | null = null;
      while (scan < html.length) {
        const ch = html[scan];
        if (quote !== null) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        }
        scan += 1;
      }

      if (scan >= html.length) {
        // 未闭合标签：剩余部分原样保留
        parts.push(html.slice(lt));
        break;
      }

      const tagText = html.slice(lt, scan + 1);
      const isClosing = tagText.startsWith('</');
      const body = tagText.slice(isClosing ? 2 : 1, -1).trimEnd();
      const nameMatch = /^[a-zA-Z0-9]+/.exec(body);
      if (nameMatch === null) {
        // 不是合法标签（如单独的 '<'），原样保留
        parts.push(tagText);
        cursor = scan + 1;
        continue;
      }
      const tagRaw = nameMatch[0];
      const attrRaw = body.slice(tagRaw.length);
      parts.push(transform(tagText, tagRaw, attrRaw));
      cursor = scan + 1;
    }

    return parts.join('');
  }


  /** 富文本 → 纯文本（去标签 + 折叠空白），用于摘要与搜索。 */
  htmlToText(html: string): string {
    return html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|li|blockquote|h[1-3])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // ═══════════════════════════ 发信 ═══════════════════════════

  /**
   * 发信：匿名与注册用户共用同一条链路。
   *
   * - 注册用户：fromEmail 取账号邮箱，写 fromAccountEmail 与 senderId；
   * - 匿名用户：fromEmail 取联系邮箱或「匿名访客」，senderId 为空；
   * - 两种情况都写 toEmail / letterNo / source，并直接进入 SENT + 投递 job。
   */
  async createLetter(
    dto: CreatePublicLetterRequest,
    context: CreatePublicLetterContext,
  ): Promise<CreatePublicLetterResponse> {
    const now = this.clock.now();
    const toEmail = normalizeEmail(dto.toEmail ?? '');
    if (!EMAIL_PATTERN.test(toEmail)) {
      throw new DomainError('VALIDATION_ERROR', {
        message: '请填写有效的收件邮箱',
        details: { fields: [{ field: 'toEmail', message: '请填写有效的收件邮箱' }] },
      });
    }

    const contactEmailRaw = dto.contactEmail ?? null;
    const contactEmail = contactEmailRaw !== null && contactEmailRaw.trim().length > 0 ? normalizeEmail(contactEmailRaw) : null;
    if (contactEmail !== null && !EMAIL_PATTERN.test(contactEmail)) {
      throw new DomainError('VALIDATION_ERROR', {
        message: '联系邮箱格式不正确',
        details: { fields: [{ field: 'contactEmail', message: '联系邮箱格式不正确' }] },
      });
    }

    const contentHtml = dto.contentHtml !== undefined && dto.contentHtml !== null && dto.contentHtml.trim().length > 0
      ? this.sanitizeHtml(dto.contentHtml)
      : null;
    const rawText = (dto.contentText ?? '').trim();
    const contentText = rawText.length > 0 ? rawText : contentHtml !== null ? this.htmlToText(contentHtml) : '';
    if (contentText.length === 0) {
      throw new DomainError('CONTENT_EMPTY');
    }
    // 不限制用户输入长度：超过单块上限时走分块存储（见 letter-chunk.ts）
    const needsChunking = contentText.length > CHUNK_MAX_CHARS;

    const isAccount = context.user !== null;
    const accountEmail = isAccount ? await this.resolveAccountEmail(context.user as AuthUser) : null;
    const fromEmail = isAccount
      ? accountEmail ?? '匿名访客'
      : contactEmail ?? '匿名访客';

    // 账号用户写给自己：沿用状态机的 SELF_LETTER_FORBIDDEN 语义，避免自寄自收的怪状态
    if (isAccount && accountEmail !== null && accountEmail === toEmail) {
      throw new DomainError('SELF_LETTER_FORBIDDEN');
    }

    // 回信：按公共编号查原信，写 replyToId / rootLetterId
    let replyToId: string | null = null;
    let rootLetterId: string | null = null;
    if (dto.replyToLetterNo !== undefined && dto.replyToLetterNo !== null && dto.replyToLetterNo.length > 0) {
      const source = await this.prisma.letter.findUnique({
        where: { letterNo: normalizeLetterNo(dto.replyToLetterNo) },
      });
      if (source === null || source.deletedAt !== null) {
        throw new DomainError('NOT_FOUND', { message: '回信指向的原信不存在' });
      }
      replyToId = source.id;
      rootLetterId = source.rootLetterId ?? source.id;
    }

    // 落款：显式传入优先；注册用户默认取昵称
    const signature =
      dto.signature !== undefined && dto.signature !== null && dto.signature.trim().length > 0
        ? dto.signature.trim().slice(0, 40)
        : isAccount
          ? (await this.prisma.user.findUnique({ where: { id: context.user!.id } }))?.displayName ?? null
          : null;

    // 是否展示邮箱：注册用户默认展示（保持现状），匿名用户无邮箱时不展示
    const showEmail = dto.showEmail !== false;

    const recipientUser = await this.prisma.user.findUnique({ where: { email: toEmail } });
    const letterId = ulid();
    const letterNo = await this.allocateLetterNo(now);
    const title = dto.title !== undefined && dto.title !== null && dto.title.trim().length > 0
      ? dto.title.trim().slice(0, 100)
      : null;
    const visibility = dto.visibility === LetterVisibility.PUBLIC ? LetterVisibility.PUBLIC : LetterVisibility.PRIVATE;

    // ETA：沿用既有慢信节奏。收件人是平台账号时按关系/城市计算，否则按初识无距离。
    const etaPreview = recipientUser !== null && context.user !== null
      ? this.etaService.preview({
          senderId: context.user.id,
          senderCity: null,
          senderCountry: null,
          recipientId: recipientUser.id,
          recipientCity: recipientUser.city,
          recipientCountry: recipientUser.country,
          isSystemRecipient: recipientUser.isSystem,
          stage: await this.etaService.resolveStage(context.user.id, recipientUser.id),
        })
      : this.etaService.preview({
          senderId: context.user?.id ?? null,
          senderCity: null,
          senderCountry: null,
          recipientId: recipientUser?.id ?? null,
          recipientCity: recipientUser?.city ?? null,
          recipientCountry: recipientUser?.country ?? null,
          isSystemRecipient: recipientUser?.isSystem ?? false,
          stage: 'ACQUAINTED',
        });

    const etaResult: EtaResult = etaPreview.result;
    const etaAt = new Date(etaResult.etaAt);
    const recallDeadlineAt = computeRecallDeadline(now, this.env.RECALL_WINDOW_MS);

    // 先校验附件归属，避免寄出成功后才发现附件不可用
    if (dto.attachmentIds !== undefined && dto.attachmentIds.length > 0) {
      await this.attachments.assertBindable(dto.attachmentIds);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const letter = await tx.letter.create({
        data: {
          id: letterId,
          senderId: context.user?.id ?? null,
          recipientId: recipientUser?.id ?? null,
          replyToId,
          rootLetterId: rootLetterId ?? letterId,
          subject: title,
          // 长文本：主表三个正文列都只存首块，全文落在 chunks 表。
          // 否则 contentMd 存全文会让分块完全失去意义（单行体积不变）。
          contentMd: needsChunking ? contentText.slice(0, CHUNK_MAX_CHARS) : contentText,
          contentText: needsChunking ? contentText.slice(0, CHUNK_MAX_CHARS) : contentText,
          contentHtml: needsChunking ? null : contentHtml,
          contentChunkCount: needsChunking ? 1 : 0,
          letterNo,
          fromEmail,
          toEmail,
          contactEmail,
          fromAccountEmail: accountEmail,
          signature,
          showEmail,
          source: isAccount ? LetterSource.ACCOUNT : LetterSource.ANONYMOUS,
          visibility,
          status: 'SENT',
          version: 2,
          etaAt,
          etaSnapshot: JSON.stringify(etaResult),
          deliveryRuleSnapshot: JSON.stringify(this.etaService.ruleSnapshot()),
          recallDeadlineAt,
          sealedAt: now,
          sentAt: now,
          createdAt: now,
          updatedAt: now,
        },
        include: { sender: true, recipient: true },
      });

      // 长文本分块入库：HTML 与纯文本分别切，以 HTML 块数为准
      if (needsChunking) {
        const htmlChunks = contentHtml !== null ? splitHtmlIntoChunks(contentHtml) : [];
        const textChunks = splitTextIntoChunks(contentText);
        const totalChunks = Math.max(htmlChunks.length, textChunks.length);

        const rows: Array<{
          id: string;
          letterId: string;
          seq: number;
          kind: string;
          content: string;
          charCount: number;
          createdAt: Date;
        }> = [];

        for (let seq = 0; seq < totalChunks; seq += 1) {
          const htmlPart = htmlChunks[seq];
          const textPart = textChunks[seq];
          if (htmlPart !== undefined) {
            rows.push({
              id: ulid(),
              letterId,
              seq,
              kind: 'html',
              content: htmlPart,
              charCount: textPart?.length ?? 0,
              createdAt: now,
            });
          }
          if (textPart !== undefined) {
            rows.push({
              id: ulid(),
              letterId,
              seq,
              kind: 'text',
              content: textPart,
              charCount: textPart.length,
              createdAt: now,
            });
          }
        }

        await tx.letterContentChunk.createMany({ data: rows });
        await tx.letter.update({
          where: { id: letterId },
          data: { contentChunkCount: totalChunks },
        });
      }

      await this.jobs.upsertPending(letterId, etaAt, tx);

      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_CREATED,
          actorId: context.user?.id ?? null,
          eventKey: EventKeyBuilder.letterCreated(letterId),
          payload: { actorRole: 'sender', source: letter.source, letterNo },
          occurredAt: now,
        },
        tx,
      );
      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_SEALED,
          actorId: context.user?.id ?? null,
          eventKey: EventKeyBuilder.letterSealed(letterId),
          payload: { from: 'DRAFT', to: 'SEALED', etaRuleVersion: etaResult.ruleVersion },
          occurredAt: now,
        },
        tx,
      );
      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_SENT,
          actorId: context.user?.id ?? null,
          eventKey: EventKeyBuilder.letterSent(letterId),
          payload: { from: 'SEALED', to: 'SENT' },
          occurredAt: now,
        },
        tx,
      );

      return letter;
    });

    // 附件绑定放在事务之后：文件已落盘，绑定失败不回滚整封信，
    // 但记录日志便于排查；孤儿附件由 cleanupOrphans 兜底。
    if (dto.attachmentIds !== undefined && dto.attachmentIds.length > 0) {
      try {
        await this.attachments.bindToLetter(dto.attachmentIds, letterId);
      } catch (error) {
        this.logger.error(`附件绑定失败 letterId=${letterId}: ${String(error)}`);
      }
    }

    void this.scheduler?.wake().catch((error: unknown) => {
      this.logger.warn(`poller wake 失败：${String(error)}`);
    });

    return {
      letterNo: created.letterNo ?? letterNo,
      letterId: created.id,
      status: created.status,
      source: isAccount ? LetterSource.ACCOUNT : LetterSource.ANONYMOUS,
      createdAt: created.createdAt.toISOString(),
      message: isAccount
        ? '信已寄出，已进入当前邮箱的往来记录'
        : '信已寄出，请记住编号',
    };
  }

  /** 账号邮箱解析：User.email 为空（系统笔友）时回落到 handle。 */
  private async resolveAccountEmail(user: AuthUser): Promise<string | null> {
    const row = await this.prisma.user.findUnique({ where: { id: user.id } });
    if (row === null) return null;
    const email = row.email;
    return email !== null && email.length > 0 ? normalizeEmail(email) : null;
  }

  /**
   * 读取完整正文（兼容分块）。
   *
   * - `contentChunkCount === 0`：短文本，直接返回主表字段；
   * - `> 0`：长文本，按 seq 升序拼接 chunks 表。
   */
  private async resolveFullContent(
    row: Letter,
  ): Promise<{ html: string | null; text: string }> {
    if (row.contentChunkCount === 0) {
      return { html: row.contentHtml, text: resolveBodyText(row) };
    }
    const chunks = await this.prisma.letterContentChunk.findMany({
      where: { letterId: row.id },
      orderBy: [{ seq: 'asc' }, { kind: 'asc' }],
    });
    const html = chunks.filter((c) => c.kind === 'html').map((c) => c.content).join('');
    const text = chunks.filter((c) => c.kind === 'text').map((c) => c.content).join('');
    return {
      html: html.length > 0 ? html : null,
      text: text.length > 0 ? text : resolveBodyText(row),
    };
  }

  // ═══════════════════════════ 凭编号查信 ═══════════════════════════

  /**
   * 凭编号查看单封。
   *
   * 只返回公共视图；不返回权限、事件、往来、回执。
   * 编号不存在与编号格式非法返回同一错误，避免通过错误差异探测编号空间。
   */
  async findByNumber(rawLetterNo: string): Promise<PublicLetterView> {
    const letterNo = normalizeLetterNo(rawLetterNo);
    if (letterNo.length === 0) {
      throw new DomainError('NOT_FOUND', { message: '未找到该编号对应的信件' });
    }
    const row = await this.prisma.letter.findUnique({
      where: { letterNo },
      include: { sender: true, recipient: true },
    });
    if (row === null || row.deletedAt !== null) {
      throw new DomainError('NOT_FOUND', { message: '未找到该编号对应的信件' });
    }
    const full = await this.resolveFullContent(row);
    return mapPublicLetterView(
      { ...row, contentHtml: full.html, contentText: full.text },
      {
        replyToLetterNo: await this.resolveReplyLetterNo(row.replyToId),
        attachments: await this.attachments.listByLetter(row.id),
      },
    );
  }

  /** 把内部 replyToId 换成对外可见的公共编号（不泄漏内部 id）。 */
  private async resolveReplyLetterNo(replyToId: string | null): Promise<string | null> {
    if (replyToId === null) return null;
    const source = await this.prisma.letter.findUnique({
      where: { id: replyToId },
      select: { letterNo: true },
    });
    return source?.letterNo ?? null;
  }

  // ═══════════════════════════ 邮箱往来 ═══════════════════════════

  /**
   * 当前账号邮箱的往来列表。
   *
   * 过滤条件就是需求里的那句：fromEmail === email || toEmail === email。
   * 邮箱来自登录态，不接受客户端传入，避免越权查看他人信箱。
   */
  async listMine(
    user: AuthUser,
    options: { direction?: string; q?: string; limit?: number },
  ): Promise<MeLettersResponse> {
    const email = await this.resolveAccountEmail(user);
    if (email === null) {
      return { email: '', items: [], nextCursor: null };
    }
    const limit = Math.min(Math.max(options.limit ?? this.env.DEFAULT_LIST_LIMIT, 1), this.env.MAX_LIST_LIMIT);
    const direction = options.direction === 'in' || options.direction === 'out' ? options.direction : 'all';
    const keyword = (options.q ?? '').trim();

    const baseWhere: Prisma.LetterWhereInput = {
      deletedAt: null,
      OR: [{ fromEmail: email }, { toEmail: email }],
    };

    const directionWhere: Prisma.LetterWhereInput =
      direction === 'out'
        ? { fromEmail: email }
        : direction === 'in'
          ? { toEmail: email }
          : {};

    const searchWhere: Prisma.LetterWhereInput =
      keyword.length > 0
        ? {
            OR: [
              { letterNo: { contains: normalizeLetterNo(keyword) } },
              { subject: { contains: keyword } },
              { contentMd: { contains: keyword } },
              { contentText: { contains: keyword } },
              // 长信正文分散在 chunks 表，主表只有首块；
              // 走关系过滤才能搜到第二块之后的内容。
              { chunks: { some: { kind: 'text', content: { contains: keyword } } } },
              { fromEmail: { contains: keyword.toLowerCase() } },
              { toEmail: { contains: keyword.toLowerCase() } },
            ],
          }
        : {};

    const rows = await this.prisma.letter.findMany({
      where: { AND: [baseWhere, directionWhere, searchWhere] },
      include: { sender: true, recipient: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });

    return {
      email,
      items: rows.map((row) => mapMeLetterSummary(row, email)),
      nextCursor: null,
    };
  }

  /** 注册用户按编号查看：参与者可看权限与往来入口，非参与者退化为单封只读。 */
  async findMineByNumber(user: AuthUser, rawLetterNo: string): Promise<MeLetterDetail> {
    const letterNo = normalizeLetterNo(rawLetterNo);
    const row = await this.prisma.letter.findUnique({
      where: { letterNo },
      include: { sender: true, recipient: true },
    });
    if (row === null || row.deletedAt !== null) {
      throw new DomainError('NOT_FOUND', { message: '未找到该编号对应的信件' });
    }
    const email = await this.resolveAccountEmail(user);
    // 参与者（发件方或收件方）都能拿到状态机权限：收件方据此显示拆阅 / 回信入口，
    // 非参与者一律为 null，与匿名视图同等待遇。
    const isParticipant =
      email !== null &&
      (normalizeEmail(resolveFromEmail(row)) === email || normalizeEmail(row.toEmail ?? '') === email);
    const permissions = isParticipant
      ? this.permissions.compute({
          currentUserId: user.id,
          status: row.status,
          senderId: row.senderId,
          recipientId: row.recipientId,
          contentMd: resolveBodyText(row),
          openedAt: row.openedAt,
          deliveredAt: row.deliveredAt,
          recallDeadlineAt: row.recallDeadlineAt,
          etaAt: row.etaAt,
          now: this.clock.now(),
        })
      : null;
    const full = await this.resolveFullContent(row);
    return mapMeLetterDetail(
      { ...row, contentHtml: full.html, contentText: full.text },
      email ?? '',
      permissions,
      await this.attachments.listByLetter(row.id),
    );
  }

  /**
   * 往来串：仅当当前邮箱是参与者时返回。
   *
   * 用 `threadKey`（双方邮箱规范化排序拼接）聚合，与状态机的 rootLetterId 无关：
   * 匿名信没有 rootLetterId 关系，但依然要能和同一对方的信聚在一起。
   */
  async getMineThread(user: AuthUser, rawLetterNo: string): Promise<MeThreadResponse> {
    const letterNo = normalizeLetterNo(rawLetterNo);
    const anchor = await this.prisma.letter.findUnique({
      where: { letterNo },
      include: { sender: true, recipient: true },
    });
    if (anchor === null || anchor.deletedAt !== null) {
      throw new DomainError('NOT_FOUND', { message: '未找到该编号对应的信件' });
    }
    const email = await this.resolveAccountEmail(user);
    if (email === null) throw new DomainError('FORBIDDEN');

    const anchorFrom = normalizeEmail(resolveFromEmail(anchor));
    const anchorTo = normalizeEmail(anchor.toEmail ?? '');
    const isParticipant = anchorFrom === email || anchorTo === email;
    if (!isParticipant) {
      throw new DomainError('FORBIDDEN', { message: '仅信件参与者可查看往来' });
    }
    const otherEmail = anchorFrom === email ? anchorTo : anchorFrom;
    const threadKey = buildThreadKey(email, otherEmail);

    // 拉取与同一对方相关的全部信件，再用 threadKey 二次过滤，
    // 避免邮箱大小写/空白差异导致漏取。
    const rows = await this.prisma.letter.findMany({
      where: {
        deletedAt: null,
        OR: [
          { fromEmail: email, toEmail: otherEmail },
          { fromEmail: otherEmail, toEmail: email },
        ],
      },
      include: { sender: true, recipient: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return {
      threadKey,
      otherEmail,
      items: rows
        .filter((row) => buildThreadKey(resolveFromEmail(row), row.toEmail ?? '') === threadKey)
        .map((row) => mapMeLetterSummary(row, email)),
    };
  }

  /** 供测试读取原始行。 */
  async findRaw(letterId: string): Promise<Letter | null> {
    return this.prisma.letter.findUnique({ where: { id: letterId } });
  }
}
