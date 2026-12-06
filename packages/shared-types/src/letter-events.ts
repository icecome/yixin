/**
 * 信件事件类型（`<domain>.<action>` 小写点分）。
 */
export const LetterEventType = {
  LETTER_CREATED: 'letter.created',
  LETTER_SEALED: 'letter.sealed',
  LETTER_UNSEALED: 'letter.unsealed',
  LETTER_SENT: 'letter.sent',
  LETTER_OPENED: 'letter.opened',
  LETTER_REPLIED: 'letter.replied',
  LETTER_REPLY_DRAFTED: 'letter.reply_drafted',
  LETTER_RECALLED: 'letter.recalled',
  DELIVERY_TRANSIT: 'delivery.transit',
  DELIVERY_DELIVERED: 'delivery.delivered',
} as const;
export type LetterEventType = (typeof LetterEventType)[keyof typeof LetterEventType];

export const LETTER_EVENT_TYPE_VALUES: readonly LetterEventType[] = Object.values(LetterEventType);

/** 事件幂等键构造函数（统一规范）：`<domain>:<action>:<id>[:<scope>]`。 */
export const EventKeyBuilder = {
  letterCreated: (letterId: string): string => `letter:created:${letterId}`,
  letterSealed: (letterId: string): string => `letter:sealed:${letterId}`,
  letterUnsealed: (letterId: string): string => `letter:unsealed:${letterId}`,
  letterSent: (letterId: string): string => `letter:sent:${letterId}`,
  /** 回执幂等键带 reader 作用域（对齐 §9.8）。 */
  letterOpened: (letterId: string, readerId: string): string => `letter:open:${letterId}:${readerId}`,
  letterReplied: (letterId: string): string => `letter:replied:${letterId}`,
  letterReplyDrafted: (letterId: string): string => `letter:reply_drafted:${letterId}`,
  letterRecalled: (letterId: string): string => `letter:recalled:${letterId}`,
  deliveryTransit: (letterId: string): string => `delivery:transit:${letterId}`,
  deliveryDelivered: (letterId: string): string => `delivery:delivered:${letterId}`,
} as const;
