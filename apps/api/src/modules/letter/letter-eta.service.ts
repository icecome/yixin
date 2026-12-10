/**
 * ETA 服务：读取关系阶段 + 双方城市/国家 + 系统笔友标记，产出 EtaResult。
 * 规则实现全部委托给 `@chisu/shared-types` 的 `computeEta`（前后端同一实现）。
 */
import { Inject, Injectable } from '@nestjs/common';
import {
  computeEta,
  ETA_RULE_VERSION,
  type EtaResult,
  type RelationStage,
} from '@chisu/shared-types';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { ClockService } from '../../core/clock/clock.service';
import { PrismaService } from '../../core/prisma/prisma.service';

export interface EtaSubject {
  senderId: string | null;
  senderCity: string | null;
  senderCountry: string | null;
  recipientId: string | null;
  recipientCity: string | null;
  recipientCountry: string | null;
  isSystemRecipient: boolean;
}

export interface EtaPreviewMeta {
  stage: RelationStage;
  senderCity: string | null;
  recipientCity: string | null;
}

export interface EtaPreview {
  result: EtaResult;
  meta: EtaPreviewMeta;
}

@Injectable()
export class LetterEtaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  /**
   * 规范化关系配对（userAId < userBId）。
   */
  static normalizePair(a: string, b: string): [string, string] {
    return a < b ? [a, b] : [b, a];
  }

  /**
   * 查询两人关系阶段（不存在时默认 ACQUAINTED）。
   */
  async resolveStage(userIdA: string, userIdB: string): Promise<RelationStage> {
    const [userAId, userBId] = LetterEtaService.normalizePair(userIdA, userIdB);
    const rel = await this.prisma.relationship.findUnique({
      where: { userAId_userBId: { userAId, userBId } },
    });
    if (rel === null) return 'ACQUAINTED';
    return rel.stage === 'FAMILIAR' ? 'FAMILIAR' : 'ACQUAINTED';
  }

  /**
   * 按 letterId 计算 ETA 预览（含 meta 便于 explainLines）。
   *
   * 匿名信（senderId / recipientId 为 null）没有账号关系与城市信息，
   * 直接按「初识 + 无距离信息」计算：ETA 只表达「慢一点」的节奏，不承担业务判定。
   */
  async previewByLetter(letterId: string): Promise<EtaPreview> {
    const letter = await this.prisma.letter.findUnique({
      where: { id: letterId },
      include: { sender: true, recipient: true },
    });
    if (letter === null) {
      throw new Error(`letter not found for eta preview: ${letterId}`);
    }
    const stage =
      letter.senderId !== null && letter.recipientId !== null
        ? await this.resolveStage(letter.senderId, letter.recipientId)
        : ('ACQUAINTED' as RelationStage);
    return this.preview({
      senderId: letter.senderId,
      senderCity: letter.sender?.city ?? null,
      senderCountry: letter.sender?.country ?? null,
      recipientId: letter.recipientId,
      recipientCity: letter.recipient?.city ?? null,
      recipientCountry: letter.recipient?.country ?? null,
      isSystemRecipient: letter.recipient?.isSystem ?? false,
      stage,
    });
  }

  /**
   * 纯计算入口（给定主体信息 + 阶段）。
   */
  preview(subject: EtaSubject & { stage?: RelationStage }): EtaPreview {
    const stage: RelationStage = subject.stage ?? 'ACQUAINTED';
    const result = computeEta({
      stage,
      senderCity: subject.senderCity,
      senderCountry: subject.senderCountry,
      recipientCity: subject.recipientCity,
      recipientCountry: subject.recipientCountry,
      isSystemRecipient: subject.isSystemRecipient,
      now: this.clock.now(),
      hourScale: this.env.DEV_ETA_SCALE,
      systemEtaSeconds: this.env.SYSTEM_LETTER_ETA_SECONDS,
    });
    return {
      result,
      meta: {
        stage,
        senderCity: subject.senderCity,
        recipientCity: subject.recipientCity,
      },
    };
  }

  /** 规则版本串（写入 deliveryRuleSnapshot）。 */
  ruleSnapshot(): { ruleVersion: string; recallWindowMs: number; etaScale: number } {
    return {
      ruleVersion: ETA_RULE_VERSION,
      recallWindowMs: this.env.RECALL_WINDOW_MS,
      etaScale: this.env.DEV_ETA_SCALE,
    };
  }
}
