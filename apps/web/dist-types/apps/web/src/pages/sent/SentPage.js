import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 寄出成功页：展示编号，提供复制与查看入口。
 *
 * 状态来自 `navigate(..., { state })`；直接刷新该路由时没有 state，
 * 退化为「从地址栏编号展示」的只读提示，不伪造成功态。
 */
import { useCallback, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import styles from './SentPage.module.css';
/**
 * 寄出成功页。
 */
export function SentPage() {
    const params = useParams();
    const location = useLocation();
    const state = (location.state ?? {});
    const letterNo = state.letterNo ?? params.letterNo ?? '';
    const [copied, setCopied] = useState(false);
    const copy = useCallback(async () => {
        if (letterNo.length === 0)
            return;
        try {
            await navigator.clipboard.writeText(letterNo);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        }
        catch {
            setCopied(false);
        }
    }, [letterNo]);
    if (letterNo.length === 0) {
        return (_jsx("div", { className: styles.page, children: _jsxs("div", { className: styles.panel, children: [_jsx("h1", { className: styles.title, children: "\u6CA1\u6709\u53EF\u5C55\u793A\u7684\u7F16\u53F7" }), _jsx("p", { className: styles.lead, children: "\u8BF7\u4ECE\u5199\u4FE1\u9875\u5BC4\u51FA\u4E00\u5C01\u4FE1\uFF0C\u6216\u76F4\u63A5\u51ED\u7F16\u53F7\u67E5\u4FE1\u3002" }), _jsxs("div", { className: styles.actions, children: [_jsx(Link, { to: "/compose", className: styles.primary, children: "\u5199\u4E00\u5C01\u4FE1" }), _jsx(Link, { to: "/find", className: styles.outline, children: "\u51ED\u7F16\u53F7\u67E5\u4FE1" })] })] }) }));
    }
    const anonymous = state.anonymous === true;
    return (_jsx("div", { className: styles.page, children: _jsxs("div", { className: styles.panel, children: [_jsx("div", { className: styles.icon, "aria-hidden": "true", children: _jsx("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", children: _jsx("path", { d: "m5 12 4 4L19 6" }) }) }), _jsx("h1", { className: styles.title, children: "\u4FE1\u5DF2\u5BC4\u51FA" }), _jsx("p", { className: styles.lead, children: state.message ?? (anonymous ? '请记住这封信的编号，匿名状态只能凭编号查看这一封。' : '这封信已进入当前邮箱的往来记录。') }), _jsxs("div", { className: styles.stamp, "data-testid": "sent-letter-no", children: [_jsx("span", { className: styles.stampLabel, children: "LETTER NO." }), _jsx("span", { className: styles.stampValue, children: letterNo })] }), _jsxs("div", { className: styles.actions, children: [_jsx("button", { type: "button", className: styles.primary, onClick: () => void copy(), children: copied ? '已复制' : '复制编号' }), _jsx(Link, { to: `/letter/${encodeURIComponent(letterNo)}`, className: styles.outline, children: "\u67E5\u770B\u8FD9\u5C01\u4FE1" }), _jsx(Link, { to: "/", className: styles.ghost, children: "\u8FD4\u56DE\u9996\u9875" })] })] }) }));
}
