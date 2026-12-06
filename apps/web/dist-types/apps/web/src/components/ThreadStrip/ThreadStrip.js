import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * ThreadStrip：对话串（同一 rootLetterId 下的往返信件），F-07 要求"回信会话可见"。
 */
import { Link } from 'react-router-dom';
import { formatDateTime, formatStatus, truncate } from '../../lib/format';
import styles from './ThreadStrip.module.css';
/**
 * 渲染横向/纵向串列。
 * @param props 见 {@link ThreadStripProps}。
 */
export function ThreadStrip({ items, currentLetterId }) {
    const ordered = [...items].sort((left, right) => {
        const leftTime = new Date(left.createdAt).getTime();
        const rightTime = new Date(right.createdAt).getTime();
        return leftTime - rightTime;
    });
    return (_jsx("ol", { className: styles.strip, "data-testid": "thread-strip", children: ordered.map((item, index) => {
            const active = currentLetterId !== null && currentLetterId !== undefined && item.id === currentLetterId;
            const title = item.subject !== null && item.subject.length > 0 ? item.subject : '（无题）';
            return (_jsxs("li", { className: styles.item, children: [_jsx("span", { className: styles.index, children: index + 1 }), _jsxs(Link, { to: `/letters/${item.id}`, className: active ? `${styles.link} ${styles.active}` : styles.link, "aria-current": active ? 'page' : undefined, children: [_jsx("span", { className: styles.title, children: title }), _jsxs("span", { className: styles.meta, children: [formatStatus(item.status), " \u00B7 ", formatDateTime(item.createdAt)] }), _jsx("span", { className: styles.preview, children: truncate(item.preview, 60) })] })] }, item.id));
        }) }));
}
