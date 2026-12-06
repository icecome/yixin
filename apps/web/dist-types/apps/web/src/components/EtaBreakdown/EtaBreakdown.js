import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import styles from './EtaBreakdown.module.css';
/**
 * 渲染 ETA 明细。
 * @param props 见 {@link EtaBreakdownProps}。
 */
export function EtaBreakdown({ breakdown, explainLines, etaAt, etaText }) {
    const lines = explainLines !== undefined && explainLines.length > 0
        ? explainLines
        : buildFallbackExplainLines(breakdown);
    return (_jsxs("section", { className: styles.card, "aria-label": "\u6295\u9012\u65F6\u95F4\u8BF4\u660E", "data-testid": "eta-breakdown", children: [_jsxs("header", { className: styles.header, children: [_jsx("h3", { className: styles.title, children: "\u8FD9\u5C01\u4FE1\u5927\u6982\u4EC0\u4E48\u65F6\u5019\u5230" }), etaText !== undefined && etaText !== null ? _jsx("p", { className: styles.eta, children: etaText }) : null] }), _jsx("p", { className: styles.formula, "data-testid": "eta-formula", children: breakdown.formulaText }), _jsxs("dl", { className: styles.rows, children: [_jsxs("div", { className: styles.row, children: [_jsx("dt", { children: "\u57FA\u7840\u65F6\u95F4" }), _jsxs("dd", { children: [breakdown.baseHours, " \u5C0F\u65F6", _jsxs("span", { className: styles.reason, children: ["\uFF08", breakdown.baseReason, "\uFF09"] })] })] }), _jsxs("div", { className: styles.row, children: [_jsx("dt", { children: "\u8DDD\u79BB\u52A0\u6210" }), _jsxs("dd", { children: [breakdown.distanceHours, " \u5C0F\u65F6", _jsxs("span", { className: styles.reason, children: ["\uFF08", breakdown.distanceReason, "\uFF09"] })] })] }), _jsxs("div", { className: styles.rowTotal, children: [_jsx("dt", { children: "\u5408\u8BA1" }), _jsxs("dd", { children: [breakdown.totalHours, " \u5C0F\u65F6"] })] })] }), _jsx("ul", { className: styles.lines, children: lines.map((line) => (_jsx("li", { children: line }, line))) }), _jsxs("p", { className: styles.note, children: ["\u4FE1\u5C01\u6837\u5F0F\u53EA\u662F\u5FC3\u610F\uFF0C\u4E0D\u53C2\u4E0E\u6295\u9012\u65F6\u95F4\u7684\u8DDD\u79BB\u8BA1\u7B97\u3002", etaAt !== null && etaAt !== undefined ? `预计 ${formatEta(etaAt)} 抵达。` : ''] })] }));
}
/** 服务端未提供 explainLines 时的兜底解释（仍是服务端公式的直译，不重算业务）。 */
function buildFallbackExplainLines(breakdown) {
    return [
        `基础 ${breakdown.baseHours} 小时 · ${breakdown.baseReason}`,
        `距离 ${breakdown.distanceHours} 小时 · ${breakdown.distanceReason}`,
        `合计 ${breakdown.totalHours} 小时`,
    ];
}
function formatEta(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return '稍后';
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    const hour = `${date.getHours()}`.padStart(2, '0');
    const minute = `${date.getMinutes()}`.padStart(2, '0');
    return `${month}-${day} ${hour}:${minute}`;
}
