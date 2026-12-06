/**
 * 投递服务：`advanceDelivery(letterId)` 是**唯一权威推进入口**。
 * poller（快轨）与补偿扫描（兜底）以及 dev force-deliver 都调用它。
 *
 * 幂等语义（§1.4）：
 * - job 不存在 → noop(no_job)
 * - job status ∈ {DONE, CANCELLED, FAILED} → noop(reason)
 * - job runAt > now → deferred(runAt)
 * - letter status=RECALLED → 取消 job 并 noop（双保险，无「半撤回」）
 * - job PENDING → 抢锁 ACTIVE → letter SENT→IN_TRANSIT（事件 delivery.transit）
 *                   → 若 etaAt<=now 同事务直接 DELIVERED（事件 delivery.delivered 恰好 1 条）
 * - job ACTIVE → letter SENT→IN_TRANSIT / IN_TRANSIT→DELIVERED → job DONE
 */
import { Injectable, Logger } from '@nestjs/common';
import {
  EventKeyBuilder,
  isLetterStatus,
  LetterEventType,
  type LetterStatus,
} from '@chisu/shared-types';
import { ClockService } from '../../core/clock/clock.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PrismaRetryService } from '../../core/prisma/prisma-retry.service';
import { LetterEventService } from '../../modules/letter/letter-event.service';
import { assertTransition } from '../../modules/letter/letter-state-machine';
import { DeliveryJobRepo, JOB_STATUS } from './delivery-job.repo';

export type AdvanceAction =
  | 'delivered'
  | 'in_transit'
  | 'deferred'
  | 'noop'
  | 'contended'
  | 'cancelled';

export interface AdvanceDeliveryResult {
  letterId: string;
  action: AdvanceAction;
  reason?: string;
  runAt?: string;
  status?: LetterStatus;
  skipped?: boolean;
}

@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly retry: PrismaRetryService,
    private readonly jobs: DeliveryJobRepo,
    private readonly events: LetterEventService,
  ) {}

  /**
   * 测试/dev 用：把信件 ETA 直接提前到过去（同步改写 etaSnapshot.etaAt 与 job.runAt），
   * 让 advanceDelivery 立即可投递。**不用于生产路径**。
   */
  async forceDue(letterId: string, now: Date): Promise<void> {
    const letter = await this.prisma.letter.findUnique({ where: { id: letterId } });
    if (letter === null) return;
    const past = new Date(now.getTime() - 1000);
    let snapshot = letter.etaSnapshot;
    if (snapshot !== null) {
      try {
        const parsed = JSON.parse(snapshot) as { etaAt?: string };
        parsed.etaAt = past.toISOString();
        snapshot = JSON.stringify(parsed);
      } catch {
        snapshot = letter.etaSnapshot;
      }
    }
    await this.prisma.letter.update({
      where: { id: letterId },
      data: { etaAt: past, etaSnapshot: snapshot },
    });
    await this.prisma.deliveryJob.updateMany({ where: { letterId }, data: { runAt: past } });
  }

  /**
   * 幂等推进一封信的投递状态。
   */
  async advanceDelivery(letterId: string): Promise<AdvanceDeliveryResult> {
    return this.retry.withRetry(() => this.advanceOnce(letterId), `advanceDelivery(${letterId})`);
  }

  private async advanceOnce(letterId: string): Promise<AdvanceDeliveryResult> {
    const now = this.clock.now();

    const job = await this.jobs.findByLetterId(letterId);
    if (job === null) {
      return { letterId, action: 'noop', reason: 'no_job' };
    }
    if (
      job.status === JOB_STATUS.DONE ||
      job.status === JOB_STATUS.CANCELLED ||
      job.status === JOB_STATUS.FAILED
    ) {
      return { letterId, action: 'noop', reason: `job_${job.status.toLowerCase()}` };
    }

    const letter = await this.prisma.letter.findUnique({ where: { id: letterId } });
    if (letter === null) {
      return { letterId, action: 'noop', reason: 'no_letter' };
    }

    // 撤回双保险：letter 已撤回 → 取消 job，永不投递
    if (letter.status === 'RECALLED') {
      const cancelled = await this.jobs.cancelByLetter(letterId, now);
      return {
        letterId,
        action: 'cancelled',
        reason: cancelled > 0 ? 'letter_recalled' : 'job_already_terminal',
      };
    }

    // 未到期
    if (job.runAt.getTime() > now.getTime() && job.status === JOB_STATUS.PENDING) {
      return { letterId, action: 'deferred', runAt: job.runAt.toISOString() };
    }

    // 抢锁（PENDING → ACTIVE）；ACTIVE 表示上一轮已抢到，继续推进
    if (job.status === JOB_STATUS.PENDING) {
      const claimed = await this.jobs.claimPending(job.id, now);
      if (!claimed) {
        return { letterId, action: 'contended', reason: 'claim_lost' };
      }
    }

    // 事务推进 letter 状态
    return this.prisma.$transaction(
      async (tx) => {
        const fresh = await tx.letter.findUniqueOrThrow({ where: { id: letterId } });
        const currentStatus: LetterStatus = isLetterStatus(fresh.status) ? fresh.status : 'SENT';

        if (currentStatus === 'RECALLED') {
          await tx.deliveryJob.updateMany({
            where: { letterId, status: { in: [JOB_STATUS.PENDING, JOB_STATUS.ACTIVE] } },
            data: { status: JOB_STATUS.CANCELLED, finishedAt: now },
          });
          return { letterId, action: 'cancelled' as AdvanceAction, reason: 'letter_recalled' };
        }
        if (currentStatus === 'DELIVERED' || currentStatus === 'OPENED' || currentStatus === 'REPLIED') {
          // 已送达（可能上一轮同事务已推进）：确保 job DONE，事件幂等
          await tx.deliveryJob.updateMany({
            where: { letterId, status: JOB_STATUS.ACTIVE },
            data: { status: JOB_STATUS.DONE, finishedAt: now },
          });
          await this.events.emit(
            {
              letterId,
              type: LetterEventType.DELIVERY_DELIVERED,
              eventKey: EventKeyBuilder.deliveryDelivered(letterId),
              payload: { jobId: job.id },
              occurredAt: now,
            },
            tx,
          );
          return { letterId, action: 'noop' as AdvanceAction, reason: 'already_delivered', status: currentStatus };
        }
        if (currentStatus !== 'SENT' && currentStatus !== 'IN_TRANSIT') {
          return { letterId, action: 'noop' as AdvanceAction, reason: `letter_${currentStatus}`, status: currentStatus };
        }

        let workingStatus: LetterStatus = currentStatus;

        // SENT → IN_TRANSIT
        if (workingStatus === 'SENT') {
          const guard = assertTransition('SENT', 'IN_TRANSIT', 'ADVANCE', {
            actorId: 'system',
            senderId: fresh.senderId,
            recipientId: fresh.recipientId,
            currentVersion: fresh.version,
            contentLength: fresh.contentMd.length,
            now,
          });
          if (!guard.ok) {
            return { letterId, action: 'noop' as AdvanceAction, reason: 'guard_rejected' };
          }
          const moved = await tx.letter.updateMany({
            where: { id: letterId, status: 'SENT' },
            data: { status: 'IN_TRANSIT', inTransitAt: now, version: { increment: 1 } },
          });
          if (moved.count === 0) {
            return { letterId, action: 'contended' as AdvanceAction, reason: 'letter_moved' };
          }
          await this.events.emit(
            {
              letterId,
              type: LetterEventType.DELIVERY_TRANSIT,
              eventKey: EventKeyBuilder.deliveryTransit(letterId),
              payload: { jobId: job.id },
              occurredAt: now,
            },
            tx,
          );
          workingStatus = 'IN_TRANSIT';
        }

        // IN_TRANSIT → DELIVERED（仅当 etaAt <= now）
        const etaAt = fresh.etaAt ?? job.runAt;
        if (etaAt.getTime() > now.getTime()) {
          // 还没到 eta：保持 IN_TRANSIT，job 回 PENDING 等下一轮
          await tx.deliveryJob.updateMany({
            where: { letterId, status: JOB_STATUS.ACTIVE },
            data: { status: JOB_STATUS.PENDING, lockedAt: null, runAt: etaAt },
          });
          return { letterId, action: 'in_transit' as AdvanceAction, status: 'IN_TRANSIT' };
        }

        const deliverGuard = assertTransition(workingStatus, 'DELIVERED', 'ADVANCE', {
          actorId: 'system',
          senderId: fresh.senderId,
          recipientId: fresh.recipientId,
          currentVersion: fresh.version,
          contentLength: fresh.contentMd.length,
          now,
        });
        if (!deliverGuard.ok) {
          return { letterId, action: 'noop' as AdvanceAction, reason: 'guard_rejected', status: workingStatus };
        }

        const delivered = await tx.letter.updateMany({
          where: { id: letterId, status: workingStatus, deliveredAt: null },
          data: { status: 'DELIVERED', deliveredAt: now, version: { increment: 1 } },
        });
        if (delivered.count === 0) {
          return { letterId, action: 'contended' as AdvanceAction, reason: 'letter_moved', status: workingStatus };
        }

        await tx.deliveryJob.updateMany({
          where: { letterId, status: { in: [JOB_STATUS.ACTIVE, JOB_STATUS.PENDING] } },
          data: { status: JOB_STATUS.DONE, finishedAt: now },
        });
        await this.events.emit(
          {
            letterId,
            type: LetterEventType.DELIVERY_DELIVERED,
            eventKey: EventKeyBuilder.deliveryDelivered(letterId),
            payload: { jobId: job.id },
            occurredAt: now,
          },
          tx,
        );

        return { letterId, action: 'delivered' as AdvanceAction, status: 'DELIVERED' };
      },
      { timeout: 15000 },
    );
  }
}
