import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * LetterCard：信箱列表条目。
 */
import { Link } from 'react-router-dom';
import { formatDateTime, truncate } from '../../lib/format';
import { StatusBadge } from '../StatusBadge/StatusBadge';
import styles from './LetterCard.module.css';
/**
 * 渲染信件摘要卡片。
 * @param props 见 {@link LetterCardProps}。
 */
export function LetterCard({ letter, perspective }) {
    const counterpart = perspective === 'sender' ? letter.recipient : letter.sender;
    const timeText = letter.sentAt !== null ? formatDateTime(letter.sentAt) : formatDateTime(letter.updatedAt);
    const title = letter.subject !== null && letter.subject.length > 0 ? letter.subject : '（无题）';
    return (_jsxs(Link, { to: `/letters/${letter.id}`, className: styles.card, "data-testid": "letter-card", children: [_jsxs("div", { className: styles.head, children: [_jsx("span", { className: styles.counterpart, children: perspective === 'sender' ? `寄给 ${counterpart.displayName}` : `来自 ${counterpart.displayName}` }), _jsx("span", { className: styles.time, children: timeText })] }), _jsxs("div", { className: styles.titleRow, children: [_jsx("h3", { className: styles.title, children: title }), _jsx(StatusBadge, { status: letter.status }), letter.hasUnreadReply ? _jsx("span", { className: styles.unread, children: "\u6709\u65B0\u56DE\u4FE1" }) : null] }), _jsx("p", { className: styles.preview, children: truncate(letter.preview, 90) }), letter.etaAt !== null && letter.deliveredAt === null ? (_jsxs("p", { className: styles.eta, children: ["\u9884\u8BA1 ", formatDateTime(letter.etaAt), " \u62B5\u8FBE"] })) : null] }));
}
