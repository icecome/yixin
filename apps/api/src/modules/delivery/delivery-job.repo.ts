/**
 * 投递任务读写（claim / done / cancel / reset / findDue）。
 * 所有状态推进使用条件 `updateMany`，`count===0` 表示已被他人推进。
 */
import { Injectable } from '@nestjs/common';
import type { DeliveryJob, Prisma } from '@prisma/client';
import { ulid } from 'ulid';
import { PrismaService } from '../../core/prisma/prisma.service';

export type PrismaTx = Prisma.TransactionClient;

export const JOB_STATUS = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
} as const;
export type JobStatus = (typeof JOB_STATUS)[keyof typeof JOB_STATUS];

export const JOB_TYPE = {
  DELIVERY: 'DELIVERY',
} as const;

@Injectable()
export class DeliveryJobRepo {
  constructor(private readonly prisma: PrismaService) {}

  private client(tx?: PrismaTx): PrismaTx | PrismaService {
    return tx ?? this.prisma;
  }

  async findByLetterId(letterId: string, tx?: PrismaTx): Promise<DeliveryJob | null> {
    return this.client(tx).deliveryJob.findUnique({ where: { letterId } });
  }

  /**
   * 幂等创建 / 复位 job（send 用）。已存在则重置为 PENDING + 新 runAt。
   */
  async upsertPending(letterId: string, runAt: Date, tx?: PrismaTx): Promise<DeliveryJob> {
    const client = this.client(tx);
    return client.deliveryJob.upsert({
      where: { letterId },
      create: {
        id: ulid(),
        letterId,
        jobType: JOB_TYPE.DELIVERY,
        runAt,
        status: JOB_STATUS.PENDING,
        attempts: 0,
      },
      update: {
        status: JOB_STATUS.PENDING,
        runAt,
        lockedAt: null,
        finishedAt: null,
        lastError: null,
      },
    });
  }

  /**
   * 到期 job 列表（status=PENDING 且 runAt <= now）。
   */
  async findDue(now: Date, limit: number): Promise<DeliveryJob[]> {
    return this.prisma.deliveryJob.findMany({
      where: { status: JOB_STATUS.PENDING, runAt: { lte: now } },
      orderBy: { runAt: 'asc' },
      take: limit,
    });
  }

  /**
   * PENDING → ACTIVE 抢锁（条件更新）。
   * @returns 是否抢到
   */
  async claimPending(jobId: string, now: Date, tx?: PrismaTx): Promise<boolean> {
    const result = await this.client(tx).deliveryJob.updateMany({
      where: { id: jobId, status: JOB_STATUS.PENDING },
      data: { status: JOB_STATUS.ACTIVE, lockedAt: now, attempts: { increment: 1 } },
    });
    return result.count === 1;
  }

  /**
   * 标记完成（ACTIVE → DONE）。
   */
  async markDone(jobId: string, now: Date, tx?: PrismaTx): Promise<boolean> {
    const result = await this.client(tx).deliveryJob.updateMany({
      where: { id: jobId, status: JOB_STATUS.ACTIVE },
      data: { status: JOB_STATUS.DONE, finishedAt: now },
    });
    return result.count === 1;
  }

  /**
   * 按 letterId 取消（PENDING/ACTIVE → CANCELLED）。
   * @returns 取消条数（0 = 已完成或已取消）
   */
  async cancelByLetter(letterId: string, now: Date, tx?: PrismaTx): Promise<number> {
    const result = await this.client(tx).deliveryJob.updateMany({
      where: { letterId, status: { in: [JOB_STATUS.PENDING, JOB_STATUS.ACTIVE] } },
      data: { status: JOB_STATUS.CANCELLED, finishedAt: now },
    });
    return result.count;
  }

  /**
   * 卡死恢复：ACTIVE 且 lockedAt < now - stuckMs → 重置为 PENDING。
   * @returns 重置条数
   */
  async resetStuck(now: Date, stuckMs: number): Promise<number> {
    const threshold = new Date(now.getTime() - stuckMs);
    const result = await this.prisma.deliveryJob.updateMany({
      where: { status: JOB_STATUS.ACTIVE, lockedAt: { lt: threshold } },
      data: { status: JOB_STATUS.PENDING, lockedAt: null },
    });
    return result.count;
  }

  /**
   * 统计指定 job 状态数量（dev / 可观测用）。
   */
  async countByStatus(status: JobStatus): Promise<number> {
    return this.prisma.deliveryJob.count({ where: { status } });
  }
}
