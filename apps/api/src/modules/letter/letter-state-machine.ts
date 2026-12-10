/**
 * 信件状态机（纯函数，零 IO）。
 *
 * 所有写状态的服务都必须先经 `assertTransition()`，再走条件 `updateMany`。
 * 跳转表见 `@chisu/shared-types` 的 `TRANSITION_TABLE`（供单测穷举）。
 */
import {
  TRANSITION_TABLE,
  type ErrorCode,
  type LetterAction,
  type LetterStatus,
} from '@chisu/shared-types';

export interface TransitionGuardCtx {
  actorId: string;
  /** 可为 null：匿名发信没有账号发件人。null 时身份校验必然不通过（安全默认）。 */
  senderId: string | null;
  /** 可为 null：收件人是外部邮箱而非平台账号。 */
  recipientId: string | null;
  currentVersion: number;
  expectedVersion?: number;
  openedAt?: Date | null;
  deliveredAt?: Date | null;
  recallDeadlineAt?: Date | null;
  /** 投递推进用：快照 ETA（用于判定 SENT→DELIVERED 直跳是否允许） */
  etaAt?: Date | null;
  contentLength: number;
  now: Date;
}

export type TransitionResult =
  | { ok: true; nextStatus: LetterStatus; sideEffects: string[] }
  | {
      ok: false;
      code: ErrorCode;
      httpStatus: number;
      message: string;
      reason?: 'OPENED' | 'DELIVERED' | 'STATE' | 'NOT_SEALED';
    };

export interface SideEffectLabel {
  /** 每个动作成功时声明的副作用清单（供上层确认实现完整性） */
  readonly effects: readonly string[];
}

/** 每个动作成功时声明的副作用清单。 */
export const ACTION_SIDE_EFFECTS: Record<LetterAction, readonly string[]> = {
  PATCH: ['BUMP_VERSION'],
  SEAL: ['BUMP_VERSION', 'WRITE_SNAPSHOT', 'COMPUTE_ETA', 'EMIT_SEALED'],
  UNSEAL: ['BUMP_VERSION', 'CLEAR_ETA_SNAPSHOT', 'EMIT_UNSEALED'],
  SEND: ['BUMP_VERSION', 'SNAPSHOT_ETA_AT', 'SET_RECALL_DEADLINE', 'ENQUEUE_JOB', 'EMIT_SENT'],
  ADVANCE: ['EMIT_DELIVERY'],
  RECALL: ['BUMP_VERSION', 'CANCEL_JOB', 'WRITE_RESTORE_SNAPSHOT', 'EMIT_RECALLED'],
  OPEN: ['BUMP_VERSION', 'WRITE_RECEIPT', 'EMIT_OPENED'],
  REPLY_SENT: ['SET_REPLIED_AT', 'EMIT_REPLIED'],
  ARCHIVE: [],
};

function fail(
  code: ErrorCode,
  message: string,
  httpStatus = 409,
  reason?: 'OPENED' | 'DELIVERED' | 'STATE' | 'NOT_SEALED',
): TransitionResult {
  return reason === undefined
    ? { ok: false, code, httpStatus, message }
    : { ok: false, code, httpStatus, message, reason };
}

/** 判断 to 是否在 from 的合法后继里（含自跳，如 DRAFT→DRAFT）。 */
export function isTransitionAllowed(from: LetterStatus, to: LetterStatus): boolean {
  return TRANSITION_TABLE[from].includes(to);
}

/**
 * 动作 → 目标状态映射（除 ADVANCE 外均确定）。
 */
function resolveTargetStatus(action: LetterAction, from: LetterStatus): LetterStatus | null {
  switch (action) {
    case 'PATCH':
      return 'DRAFT';
    case 'SEAL':
      return 'SEALED';
    case 'UNSEAL':
      return 'DRAFT';
    case 'SEND':
      return 'SENT';
    case 'ADVANCE':
      if (from === 'SENT') return 'IN_TRANSIT';
      if (from === 'IN_TRANSIT') return 'DELIVERED';
      if (from === 'DELIVERED') return 'DELIVERED';
      return null;
    case 'RECALL':
      return 'RECALLED';
    case 'OPEN':
      return 'OPENED';
    case 'REPLY_SENT':
      return 'REPLIED';
    case 'ARCHIVE':
      return 'ARCHIVED';
    default:
      return null;
  }
}

/**
 * 断言跳转合法并返回目标状态 + 副作用。
 *
 * 校验优先级：身份 → 版本 → 事实（openedAt / deliveredAt）→ 状态表 → 业务前置。
 */
export function assertTransition(
  from: LetterStatus,
  to: LetterStatus,
  action: LetterAction,
  ctx: TransitionGuardCtx,
): TransitionResult {
  const isSender = ctx.actorId === ctx.senderId;
  const isRecipient = ctx.actorId === ctx.recipientId;

  // ── 1. 身份校验 ──
  switch (action) {
    case 'PATCH':
    case 'SEAL':
    case 'UNSEAL':
    case 'SEND':
    case 'RECALL':
      if (!isSender) return fail('FORBIDDEN', '无权操作该信件', 403);
      break;
    case 'OPEN':
    case 'REPLY_SENT':
      if (!isRecipient) return fail('FORBIDDEN', '无权操作该信件', 403);
      break;
    case 'ADVANCE':
    case 'ARCHIVE':
    default:
      break;
  }

  // ── 2. 版本校验（乐观锁）──
  const versionCheckedActions: LetterAction[] = ['PATCH', 'SEAL', 'SEND'];
  if (versionCheckedActions.includes(action) && typeof ctx.expectedVersion === 'number') {
    if (ctx.expectedVersion !== ctx.currentVersion) {
      return fail('VERSION_CONFLICT', '草稿已被其他窗口修改', 409);
    }
  }

  // ── 3. 事实优先（RECALL 需先判 openedAt 再判 deliveredAt）──
  if (action === 'RECALL') {
    if (ctx.openedAt !== null && ctx.openedAt !== undefined) {
      return fail('INVALID_STATE_TRANSITION', '对方已拆阅，无法撤回', 409, 'OPENED');
    }
    if (ctx.deliveredAt !== null && ctx.deliveredAt !== undefined) {
      return fail('INVALID_STATE_TRANSITION', '信件已送达，无法撤回', 409, 'DELIVERED');
    }
  }

  // ── 4. 业务前置（CONTENT_EMPTY 在状态表前判定，语义更直观）──
  if (action === 'SEAL' && ctx.contentLength <= 0) {
    return fail('CONTENT_EMPTY', '信件内容不能为空', 400);
  }
  if (action === 'SEND' && from === 'DRAFT') {
    return fail('INVALID_STATE_TRANSITION', '请先封装信件', 409, 'NOT_SEALED');
  }
  if (action === 'OPEN' && to === 'OPENED' && (ctx.deliveredAt === null || ctx.deliveredAt === undefined)) {
    return fail('LETTER_NOT_DELIVERED', '信件尚未送达，无法拆阅', 404);
  }

  // ── 5. 状态表校验 ──
  // 零延迟压缩：ETA 已过时允许 SENT 直达 DELIVERED（同一事务内 IN_TRANSIT 与 DELIVERED 同跳）
  if (action === 'ADVANCE' && from === 'SENT' && to === 'DELIVERED') {
    const etaAt = ctx.etaAt ?? null;
    if (etaAt !== null && etaAt.getTime() <= ctx.now.getTime()) {
      return { ok: true, nextStatus: 'DELIVERED', sideEffects: [...ACTION_SIDE_EFFECTS.ADVANCE] };
    }
  }
  if (resolveTargetStatus(action, from) !== to) {
    // 动作与目标状态不匹配（内部编程错误，防御性返回）
    return fail('INVALID_STATE_TRANSITION', '信件当前状态不可执行该操作', 409, 'STATE');
  }
  if (!isTransitionAllowed(from, to)) {
    return fail('INVALID_STATE_TRANSITION', buildStateMessage(action, from), 409, 'STATE');
  }

  return { ok: true, nextStatus: to, sideEffects: [...ACTION_SIDE_EFFECTS[action]] };
}

/**
 * 非法跳转的中文文案（区分场景）。
 */
export function buildStateMessage(action: LetterAction, from: LetterStatus): string {
  switch (action) {
    case 'PATCH':
      return from === 'SENT' || from === 'IN_TRANSIT' ? '信件已寄出，无法编辑' : '当前状态不可编辑';
    case 'SEAL':
      return from === 'SEALED' ? '信件已封装，请直接寄出' : '当前状态不可封装';
    case 'UNSEAL':
      return '已寄出的信件不可退回编辑';
    case 'SEND':
      return from === 'DRAFT' ? '请先封装信件' : '当前状态不可寄出';
    case 'RECALL':
      return '信件当前状态不可撤回';
    case 'OPEN':
      return '信件当前状态不可拆阅';
    case 'REPLY_SENT':
      return '信件当前状态不可标记为已回信';
    default:
      return '信件当前状态不可执行该操作';
  }
}
