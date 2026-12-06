/**
 * 事件写入服务（幂等：`event_key` 唯一索引，冲突静默忽略）。
 * 禁止在 payload 中放正文。
 */
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ulid } from 'ulid';
import type { LetterEventType } from '@chisu/shared-types';
import { PrismaService } from '../../core/prisma/prisma.service';

export interface EmitEventArgs {
  letterId: string;
  type: LetterEventType | string;
  actorId?: string | null;
  eventKey: string;
  payload?: Record<string, unknown>;
  occurredAt?: Date;
}

export type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class LetterEventService {
  private readonly logger = new Logger(LetterEventService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 写入事件（幂等）。可在事务客户端上调用。
   * @returns 是否真正写入（false = 幂等键已存在）
   */
  async emit(args: EmitEventArgs, tx?: PrismaTx): Promise<boolean> {
    const client = tx ?? this.prisma;
    try {
      await client.letterEvent.create({
        data: {
          id: ulid(),
          letterId: args.letterId,
          type: args.type,
          actorId: args.actorId ?? null,
          eventKey: args.eventKey,
          payload: args.payload ? JSON.stringify(args.payload) : null,
          occurredAt: args.occurredAt ?? new Date(),
        },
      });
      return true;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2002') {
        // 幂等：重复事件忽略
        return false;
      }
      throw error;
    }
  }
}
