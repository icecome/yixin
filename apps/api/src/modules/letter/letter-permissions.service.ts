/**
 * 权限计算服务：委托 `@chisu/shared-types` 的 `computePermissions`（唯一实现）。
 */
import { Injectable } from '@nestjs/common';
import {
  computePermissions,
  computeRecallCountdownSeconds,
  isLetterStatus,
  isRecallable,
  type LetterPermissions,
  type LetterStatus,
} from '@chisu/shared-types';

export interface PermissionInput {
  currentUserId: string;
  status: LetterStatus | string;
  /** null = 匿名发件人（无账号） */
  senderId: string | null;
  /** null = 收件人是外部邮箱 */
  recipientId: string | null;
  contentMd: string;
  openedAt: Date | null;
  deliveredAt: Date | null;
  recallDeadlineAt: Date | null;
  etaAt: Date | null;
  now: Date;
}

@Injectable()
export class LetterPermissionsService {
  /**
   * 计算信件权限（服务端唯一权威）。
   *
   * 身份为 null 时用空串参与比较：任何真实 userId 都不会与空串相等，
   * 于是「匿名发件人」与「外部邮箱收件人」自然拿不到发送方 / 接收方权限。
   */
  compute(input: PermissionInput): LetterPermissions {
    const status: LetterStatus = isLetterStatus(input.status) ? input.status : 'DRAFT';
    const countdown = computeRecallCountdownSeconds(input.recallDeadlineAt, input.etaAt, input.now);
    return computePermissions({
      currentUserId: input.currentUserId,
      status,
      senderId: input.senderId ?? '',
      recipientId: input.recipientId ?? '',
      contentMd: input.contentMd,
      openedAt: input.openedAt,
      deliveredAt: input.deliveredAt,
      recallDeadlineAt: input.recallDeadlineAt,
      etaAt: input.etaAt,
      now: input.now,
      recallCountdownSeconds: countdown,
    });
  }

  /** 可撤回判定（与 computePermissions 内部同一个函数）。 */
  isRecallable(input: PermissionInput): boolean {
    const status: LetterStatus = isLetterStatus(input.status) ? input.status : 'DRAFT';
    return isRecallable({
      status,
      openedAt: input.openedAt,
      deliveredAt: input.deliveredAt,
      recallDeadlineAt: input.recallDeadlineAt,
      now: input.now,
    });
  }
}
