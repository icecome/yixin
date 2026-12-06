import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import styles from './EmptyState.module.css';
/**
 * 渲染空态卡片。
 * @param props 见 {@link EmptyStateProps}。
 */
export function EmptyState({ title, description, action }) {
    return (_jsxs("div", { className: styles.wrapper, "data-testid": "empty-state", children: [_jsx("p", { className: styles.title, children: title }), _jsx("p", { className: styles.description, children: description }), action !== undefined ? _jsx("div", { className: styles.action, children: action }) : null] }));
}
