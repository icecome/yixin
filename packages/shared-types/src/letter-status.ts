/**
 * 信件状态机契约（唯一真源）。
 * 枚举值用 `as const` 对象 + 联合类型实现（对齐 SQLite 无 enum 的约束）。
 */

export const LetterStatus = {
  DRAFT: 'DRAFT',
  SEALED: 'SEALED',
  SENT: 'SENT',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  OPENED: 'OPENED',
  REPLIED: 'REPLIED',
  RECALLED: 'RECALLED',
  FAILED: 'FAILED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type LetterStatus = (typeof LetterStatus)[keyof typeof LetterStatus];

export const LETTER_STATUS_VALUES: readonly LetterStatus[] = Object.values(LetterStatus);

/** 信封类型：仅情感表达，**不参与 ETA 计算**。 */
export const ENVELOPE_TYPES = ['LINEN', 'KRAFT', 'WAX_SEAL'] as const;
export type EnvelopeType = (typeof ENVELOPE_TYPES)[number];

export const BoxKind = {
  INBOX: 'inbox',
  SENT: 'sent',
  DRAFTS: 'drafts',
} as const;
export type BoxKind = (typeof BoxKind)[keyof typeof BoxKind];

export const BOX_KIND_VALUES: readonly BoxKind[] = Object.values(BoxKind);

/** 状态机版本串（对齐裁决 2：openedAt 先于 deliveredAt 判定）。 */
export const SM_VERSION = 'sm-v2-openedat-undelivered-guard';

/** 合法跳转表（13 条，供单测穷举）。 */
export const TRANSITION_TABLE: Record<LetterStatus, LetterStatus[]> = {
  DRAFT: ['DRAFT', 'SEALED'],
  SEALED: ['DRAFT', 'SENT'],
  SENT: ['IN_TRANSIT', 'DELIVERED', 'RECALLED'],
  IN_TRANSIT: ['DELIVERED', 'RECALLED'],
  DELIVERED: ['OPENED', 'REPLIED'],
  OPENED: ['REPLIED', 'ARCHIVED'],
  REPLIED: [],
  RECALLED: [],
  FAILED: [],
  ARCHIVED: [],
};

/** 写状态的动作类型。 */
export const LetterAction = {
  PATCH: 'PATCH',
  SEAL: 'SEAL',
  UNSEAL: 'UNSEAL',
  SEND: 'SEND',
  ADVANCE: 'ADVANCE',
  RECALL: 'RECALL',
  OPEN: 'OPEN',
  REPLY_SENT: 'REPLY_SENT',
  ARCHIVE: 'ARCHIVE',
} as const;
export type LetterAction = (typeof LetterAction)[keyof typeof LetterAction];

/** 信件字符串状态 → LetterStatus 收窄守卫。 */
export function isLetterStatus(value: string): value is LetterStatus {
  return (LETTER_STATUS_VALUES as readonly string[]).includes(value);
}

/** 信封类型收窄守卫。 */
export function isEnvelopeType(value: string): value is EnvelopeType {
  return (ENVELOPE_TYPES as readonly string[]).includes(value);
}

/** 信箱类型收窄守卫。 */
export function isBoxKind(value: string): value is BoxKind {
  return (BOX_KIND_VALUES as readonly string[]).includes(value);
}
