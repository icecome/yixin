import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { formatFullDateTime } from '../../lib/format';
import styles from './SaveIndicator.module.css';
/** 状态 → 文案。 */
const LABELS = {
    IDLE: '尚未修改',
    TYPING: '正在整理…',
    SAVING: '正在保存…',
    SAVED: '已自动保存',
    SAVED_LOCAL: '已暂存于本地',
    CONFLICT: '保存冲突',
    ERROR: '保存失败',
};
/**
 * 渲染保存状态条。
 * @param props 见 {@link SaveIndicatorProps}。
 */
export function SaveIndicator({ status, lastSavedAt, errorMessage, onResolveConflict, onRetry }) {
    const isProblem = status === 'CONFLICT' || status === 'ERROR';
    const className = [styles.indicator, styles[status.toLowerCase()] ?? '', isProblem ? styles.problem : '']
        .filter((part) => part.length > 0)
        .join(' ');
    return (_jsxs("div", { className: className, role: "status", "aria-live": "polite", "data-autosave-status": status, children: [_jsx("span", { className: styles.dot, "aria-hidden": "true" }), _jsx("span", { className: styles.label, children: LABELS[status] }), status === 'SAVED' && lastSavedAt !== null ? (_jsx("span", { className: styles.time, children: formatFullDateTime(new Date(lastSavedAt).toISOString()) })) : null, isProblem && errorMessage !== null && errorMessage !== undefined ? (_jsx("span", { className: styles.error, children: errorMessage })) : null, status === 'CONFLICT' && onResolveConflict !== undefined ? (_jsx("button", { type: "button", className: styles.link, onClick: onResolveConflict, children: "\u67E5\u770B\u6700\u65B0\u7248\u672C" })) : null, status === 'ERROR' && onRetry !== undefined ? (_jsx("button", { type: "button", className: styles.link, onClick: onRetry, children: "\u91CD\u8BD5" })) : null] }));
}
