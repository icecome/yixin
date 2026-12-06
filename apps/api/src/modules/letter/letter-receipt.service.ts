/**
 * 拆阅回执服务（幂等核心：`read_receipts` UNIQUE(letter_id, reader_id)）。
 *
 * 严格幂等语义：
 * - 首次 open：写回执 + 置 openedAt + 写事件 `letter:open:{letterId}:{readerId}`
 * - 重复 open：不写事件、不改状态、openedAt 保持首次时间
 */
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ulid } from 'ulid';
import {
  EventKeyBuilder,
  isLetterStatus,
  LetterEventType,
  type LetterStatus,
} from '@chisu/shared-types';
import { DomainError } from '../../core/errors/domain-error';
import { PrismaService } from '../../core/prisma/prisma.service';
import { LetterEventService } from './letter-event.service';
import { assertTransition } from './letter-state-machine';

export type PrismaTx = Prisma.TransactionClient;

export interface OpenReceiptResult {
  openedAt: Date;
  isFirstOpen: boolean;
  readerId: string;
  letterId: string;
  nextStatus: LetterStatus;
  version: number;
}

@Injectable()
export class LetterReceiptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: LetterEventService,
  ) {}

  /**
   * 执行拆阅（单事务）。
   * 前置：recipientId===me（否则 403）；deliveredAt!=null（否则 404 LETTER_NOT_DELIVERED）。
   */
  async open(letterId: string, readerId: string, now: Date): Promise<OpenReceiptResult> {
    return this.prisma.$transaction(async (tx) => {
      const letter = await tx.letter.findUnique({ where: { id: letterId } });
      if (letter === null) {
        throw new DomainError('NOT_FOUND', { message: '信件不存在' });
      }
      if (letter.recipientId !== readerId) {
        throw new DomainError('FORBIDDEN');
      }
      if (letter.deliveredAt === null) {
        throw new DomainError('LETTER_NOT_DELIVERED');
      }

      const currentStatus: LetterStatus = isLetterStatus(letter.status) ? letter.status : 'DELIVERED';

      // 幂等写入回执：先查，再 create（事务内串行，SQLite 单写者安全）
      const existingReceipt = await tx.readReceipt.findUnique({
        where: { letterId_readerId: { letterId, readerId } },
      });

      if (existingReceipt !== null || letter.openedAt !== null) {
        // 已开过：不写事件、不改状态
        const openedAt = existingReceipt?.openedAt ?? letter.openedAt ?? now;
        if (existingReceipt === null) {
          // 极端情况（历史数据缺回执）：补一条，但 openedAt 用 letter 首次时间，不写事件
          await tx.readReceipt.create({
            data: { id: ulid(), letterId, readerId, openedAt, createdAt: now },
          });
        }
        return {
          openedAt,
          isFirstOpen: false,
          readerId,
          letterId,
          nextStatus: currentStatus,
          version: letter.version,
        };
      }

      // 首次：写回执（带唯一约束兜底）
      try {
        await tx.readReceipt.create({
          data: { id: ulid(), letterId, readerId, openedAt: now, createdAt: now },
        });
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
        // 并发重复插入：回读首次时间
        const receipt = await tx.readReceipt.findUnique({
          where: { letterId_readerId: { letterId, readerId } },
        });
        return {
          openedAt: receipt?.openedAt ?? now,
          isFirstOpen: false,
          readerId,
          letterId,
          nextStatus: currentStatus,
          version: letter.version,
        };
      }

      // 状态推进（DELIVERED → OPENED），仍走状态机
      const guard = assertTransition(currentStatus, 'OPENED', 'OPEN', {
        actorId: readerId,
        senderId: letter.senderId,
        recipientId: letter.recipientId,
        currentVersion: letter.version,
        openedAt: letter.openedAt,
        deliveredAt: letter.deliveredAt,
        contentLength: letter.contentMd.length,
        now,
      });
      if (!guard.ok) {
        // 状态机拒绝（如已 REPLIED）→ 仅置 openedAt，不改状态
        if (guard.reason === 'STATE') {
          await tx.letter.updateMany({
            where: { id: letterId, openedAt: null },
            data: { openedAt: now, version: { increment: 1 } },
          });
          await this.events.emit(
            {
              letterId,
              type: LetterEventType.LETTER_OPENED,
              actorId: readerId,
              eventKey: EventKeyBuilder.letterOpened(letterId, readerId),
              payload: { actorRole: 'recipient', from: currentStatus, to: currentStatus },
              occurredAt: now,
            },
            tx,
          );
          const fresh = await tx.letter.findUniqueOrThrow({ where: { id: letterId } });
          return {
            openedAt: now,
            isFirstOpen: true,
            readerId,
            letterId,
            nextStatus: currentStatus,
            version: fresh.version,
          };
        }
        throw new DomainError(guard.code, { message: guard.message, httpStatus: guard.httpStatus });
      }

      const updated = await tx.letter.updateMany({
        where: { id: letterId, openedAt: null },
        data: { openedAt: now, status: guard.nextStatus, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        // 并发已被别人置 openedAt → 回读幂等返回
        const fresh = await tx.letter.findUniqueOrThrow({ where: { id: letterId } });
        const receipt = await tx.readReceipt.findUnique({
          where: { letterId_readerId: { letterId, readerId } },
        });
        return {
          openedAt: receipt?.openedAt ?? fresh.openedAt ?? now,
          isFirstOpen: false,
          readerId,
          letterId,
          nextStatus: isLetterStatus(fresh.status) ? fresh.status : currentStatus,
          version: fresh.version,
        };
      }

      await this.events.emit(
        {
          letterId,
          type: LetterEventType.LETTER_OPENED,
          actorId: readerId,
          eventKey: EventKeyBuilder.letterOpened(letterId, readerId),
          payload: { actorRole: 'recipient', from: currentStatus, to: guard.nextStatus },
          occurredAt: now,
        },
        tx,
      );

      return {
        openedAt: now,
        isFirstOpen: true,
        readerId,
        letterId,
        nextStatus: guard.nextStatus,
        version: letter.version + 1,
      };
    });
  }
}
