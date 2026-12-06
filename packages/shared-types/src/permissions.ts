/**
 * 权限计算纯函数（服务端唯一权威；前端只读结果渲染）。
 */
import { isRecallable } from './recall';
import type { LetterStatus } from './letter-status';

export type RecallUnavailableReason = 'OPENED' | 'DELIVERED' | 'EXPIRED' | 'STATE';

export interface LetterPermissions {
  canEdit: boolean;
  canSeal: boolean;
  canSend: boolean;
  canRecall: boolean;
  canOpen: boolean;
  canReply: boolean;
  canViewReceipt: boolean;
  recallCountdownSeconds: number;
  recallUnavailableReason: RecallUnavailableReason | null;
}

export interface ComputePermissionsArgs {
  currentUserId: string;
  status: LetterStatus;
  senderId: string;
  recipientId: string;
  contentMd: string;
  openedAt: Date | null;
  deliveredAt: Date | null;
  recallDeadlineAt: Date | null;
  etaAt: Date | null;
  now: Date;
  /** 撤回可用的剩余秒数（已按 min(deadline, eta) 口径计算） */
  recallCountdownSeconds: number;
}

/** 可回信的原信状态集合。 */
const REPLYABLE_STATUSES: readonly LetterStatus[] = ['OPENED', 'REPLIED', 'DELIVERED'];

export function computePermissions(args: ComputePermissionsArgs): LetterPermissions {
  const isSender = args.currentUserId === args.senderId;
  const isRecipient = args.currentUserId === args.recipientId;

  const canEdit = isSender && args.status === 'DRAFT';
  const canSeal = isSender && args.status === 'DRAFT' && args.contentMd.trim().length > 0;
  const canSend = isSender && args.status === 'SEALED';

  const recallable = isRecallable({
    status: args.status,
    openedAt: args.openedAt,
    deliveredAt: args.deliveredAt,
    recallDeadlineAt: args.recallDeadlineAt,
    now: args.now,
  });
  const canRecall = isSender && recallable;

  const canOpen = isRecipient && args.status === 'DELIVERED' && args.openedAt === null;
  const canReply =
    isRecipient && args.openedAt !== null && REPLYABLE_STATUSES.includes(args.status);
  const canViewReceipt = isSender && args.openedAt !== null;

  let recallUnavailableReason: RecallUnavailableReason | null = null;
  if (!canRecall && isSender) {
    if (args.openedAt !== null) recallUnavailableReason = 'OPENED';
    else if (args.deliveredAt !== null || args.status === 'DELIVERED') recallUnavailableReason = 'DELIVERED';
    else if (args.status !== 'SENT' && args.status !== 'IN_TRANSIT') recallUnavailableReason = 'STATE';
    else recallUnavailableReason = 'EXPIRED';
  }

  return {
    canEdit,
    canSeal,
    canSend,
    canRecall,
    canOpen,
    canReply,
    canViewReceipt,
    recallCountdownSeconds: canRecall ? args.recallCountdownSeconds : 0,
    recallUnavailableReason,
  };
}
