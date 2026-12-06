export const DEFAULT_RECALL_WINDOW_MS = 30 * 60 * 1000; // 30min
/** recallDeadlineAt = sentAt + windowMs */
export function computeRecallDeadline(sentAt, windowMs = DEFAULT_RECALL_WINDOW_MS) {
    return new Date(sentAt.getTime() + windowMs);
}
/** 生效撤回截止 = min(recallDeadlineAt, etaAt)（送达即关闭撤回）。 */
export function computeEffectiveRecallDeadline(recallDeadlineAt, etaAt) {
    return recallDeadlineAt.getTime() <= etaAt.getTime() ? recallDeadlineAt : etaAt;
}
/**
 * 可撤回判定（唯一实现）：
 * status ∈ {SENT, IN_TRANSIT} ∧ openedAt == null ∧ deliveredAt == null ∧ now <= recallDeadlineAt
 * 注意使用 `<=`：t == deadline 允许撤回。
 */
export function isRecallable(args) {
    const { status, openedAt, deliveredAt, recallDeadlineAt, now } = args;
    if (status !== 'SENT' && status !== 'IN_TRANSIT')
        return false;
    if (openedAt !== null)
        return false;
    if (deliveredAt !== null)
        return false;
    if (recallDeadlineAt === null)
        return false;
    return now.getTime() <= recallDeadlineAt.getTime();
}
/** 倒计时秒数：max(0, floor(min(recallDeadlineAt, etaAt) - now)) / 1000。 */
export function computeRecallCountdownSeconds(recallDeadlineAt, etaAt, now) {
    if (recallDeadlineAt === null)
        return 0;
    const effective = etaAt !== null ? computeEffectiveRecallDeadline(recallDeadlineAt, etaAt) : recallDeadlineAt;
    const diffMs = effective.getTime() - now.getTime();
    return Math.max(0, Math.floor(diffMs / 1000));
}
