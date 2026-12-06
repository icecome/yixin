import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { formatCountdown } from '../../lib/format';
import styles from './RecallButton.module.css';
const REASON_TEXT = {
    OPENED: '对方已拆阅，撤回已关闭',
    DELIVERED: '信件已送达，撤回已关闭',
    EXPIRED: '已超过撤回时限，信件在途中',
    STATE: '当前状态无法撤回',
};
/**
 * 渲染撤回区。
 * @param props 见 {@link RecallButtonProps}。
 */
export function RecallButton({ permissions, remainingSeconds, onRecall, pending = false, errorMessage, successMessage, }) {
    const canRecall = permissions.canRecall && remainingSeconds > 0;
    return (_jsxs("div", { className: styles.wrapper, "data-testid": "recall-button", children: [canRecall ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: styles.button, onClick: onRecall, disabled: pending, children: pending ? '撤回中…' : '撤回这封信' }), _jsxs("span", { className: styles.countdown, "data-testid": "recall-countdown", children: ["\u5269\u4F59 ", formatCountdown(remainingSeconds)] })] })) : (_jsx("span", { className: styles.disabled, "data-testid": "recall-unavailable", children: permissions.recallUnavailableReason !== null
                    ? REASON_TEXT[permissions.recallUnavailableReason] ?? '无法撤回'
                    : '撤回已关闭' })), errorMessage !== null && errorMessage !== undefined ? (_jsx("span", { className: styles.error, role: "alert", children: errorMessage })) : null, successMessage !== null && successMessage !== undefined ? (_jsx("span", { className: styles.success, role: "status", children: successMessage })) : null] }));
}
