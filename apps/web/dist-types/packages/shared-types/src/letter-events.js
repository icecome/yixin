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
};
export const LETTER_EVENT_TYPE_VALUES = Object.values(LetterEventType);
/** 事件幂等键构造函数（统一规范）：`<domain>:<action>:<id>[:<scope>]`。 */
export const EventKeyBuilder = {
    letterCreated: (letterId) => `letter:created:${letterId}`,
    letterSealed: (letterId) => `letter:sealed:${letterId}`,
    letterUnsealed: (letterId) => `letter:unsealed:${letterId}`,
    letterSent: (letterId) => `letter:sent:${letterId}`,
    /** 回执幂等键带 reader 作用域（对齐 §9.8）。 */
    letterOpened: (letterId, readerId) => `letter:open:${letterId}:${readerId}`,
    letterReplied: (letterId) => `letter:replied:${letterId}`,
    letterReplyDrafted: (letterId) => `letter:reply_drafted:${letterId}`,
    letterRecalled: (letterId) => `letter:recalled:${letterId}`,
    deliveryTransit: (letterId) => `delivery:transit:${letterId}`,
    deliveryDelivered: (letterId) => `delivery:delivered:${letterId}`,
};
