/**
 * 撤回窗口规则（服务端与前端共用，保证 canRecall 与 isRecallable 不漂移）。
 */
import type { LetterStatus } from './letter-status';

export const DEFAULT_RECALL_WINDOW_MS = 30 * 60 * 1000; // 30min

export interface IsRecallableArgs {
  status: LetterStatus;
  openedAt: Date | null;
  deliveredAt: Date | null;
  recallDeadlineAt: Date | null;
  now: Date;
}

/** recallDeadlineAt = sentAt + windowMs */
export function computeRecallDeadline(sentAt: Date, windowMs: number = DEFAULT_RECALL_WINDOW_MS): Date {
  return new Date(sentAt.getTime() + windowMs);
}

/** 生效撤回截止 = min(recallDeadlineAt, etaAt)（送达即关闭撤回）。 */
export function computeEffectiveRecallDeadline(recallDeadlineAt: Date, etaAt: Date): Date {
  return recallDeadlineAt.getTime() <= etaAt.getTime() ? recallDeadlineAt : etaAt;
}

/**
 * 可撤回判定（唯一实现）：
 * status ∈ {SENT, IN_TRANSIT} ∧ openedAt == null ∧ deliveredAt == null ∧ now <= recallDeadlineAt
 * 注意使用 `<=`：t == deadline 允许撤回。
 */
export function isRecallable(args: IsRecallableArgs): boolean {
  const { status, openedAt, deliveredAt, recallDeadlineAt, now } = args;
  if (status !== 'SENT' && status !== 'IN_TRANSIT') return false;
  if (openedAt !== null) return false;
  if (deliveredAt !== null) return false;
  if (recallDeadlineAt === null) return false;
  return now.getTime() <= recallDeadlineAt.getTime();
}

/** 倒计时秒数：max(0, floor(min(recallDeadlineAt, etaAt) - now)) / 1000。 */
export function computeRecallCountdownSeconds(
  recallDeadlineAt: Date | null,
  etaAt: Date | null,
  now: Date,
): number {
  if (recallDeadlineAt === null) return 0;
  const effective = etaAt !== null ? computeEffectiveRecallDeadline(recallDeadlineAt, etaAt) : recallDeadlineAt;
  const diffMs = effective.getTime() - now.getTime();
  return Math.max(0, Math.floor(diffMs / 1000));
}
