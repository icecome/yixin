import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 首页：公共主任务板。
 *
 * 信息架构（已确认）：
 * - 唯一主任务：写一封信；
 * - 次级入口：凭编号查信；注册用户额外有「我的邮箱」；匿名用户是「了解账号」；
 * - 不做同权三卡网格，主次一眼可分。
 */
import { Link } from 'react-router-dom';
import { useIsAuthenticated } from '../../features/session/use-session';
import { useMeLetters } from '../../features/letters/public-api';
import styles from './HomePage.module.css';
/** 线性图标（统一 18px / 1.6 stroke，跟随文字色）。 */
function WriteIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("path", { d: "M4 20h4L19 9l-4-4L4 16z" }), _jsx("path", { d: "M14 6l4 4" })] }));
}
function SearchIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("circle", { cx: "11", cy: "11", r: "7" }), _jsx("path", { d: "m20 20-3.5-3.5" })] }));
}
function InboxIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("rect", { x: "3", y: "5", width: "18", height: "14", rx: "2" }), _jsx("path", { d: "m4 7 8 6 8-6" })] }));
}
function AccountIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("circle", { cx: "12", cy: "8", r: "4" }), _jsx("path", { d: "M4 21a8 8 0 0 1 16 0" })] }));
}
/**
 * 首页。
 */
export function HomePage() {
    const authenticated = useIsAuthenticated();
    const lettersQuery = useMeLetters({ limit: 3 }, authenticated);
    const total = lettersQuery.data?.items.length ?? 0;
    return (_jsxs("div", { className: styles.page, children: [_jsxs("section", { className: styles.hero, "aria-labelledby": "home-title", children: [_jsxs("div", { className: styles.heroCopy, children: [_jsx("p", { className: styles.eyebrow, children: "\u666E\u901A\u4FE1\u4EF6 \u00B7 \u7F16\u53F7\u53EF\u67E5" }), _jsx("h1", { id: "home-title", className: styles.title, children: "\u628A\u60F3\u8BF4\u7684\u8BDD\uFF0C\u5199\u6210\u4E00\u5C01\u4FE1\u3002" }), _jsx("p", { className: styles.lead, children: authenticated
                                    ? '当前邮箱下的发出与收到信件都能在这里查看，也可以凭编号查看指定单封。'
                                    : '无需注册即可写信；凭信件编号，可查看指定那一封信。' }), _jsxs("div", { className: styles.heroActions, children: [_jsx(Link, { to: "/compose", className: styles.primary, children: "\u5199\u4E00\u5C01\u4FE1" }), _jsx(Link, { to: "/find", className: styles.outline, children: "\u51ED\u7F16\u53F7\u67E5\u4FE1" })] })] }), _jsxs("div", { className: styles.stamp, "aria-hidden": "true", children: [_jsx("span", { className: styles.stampLabel, children: "LETTER NO." }), _jsx("span", { className: styles.stampValue, children: "YX-YYYYMMDD-XXXX" })] })] }), _jsxs("section", { className: styles.board, "aria-label": "\u4E3B\u8981\u64CD\u4F5C", children: [_jsxs(Link, { to: "/compose", className: styles.taskPrimary, children: [_jsx("span", { className: styles.taskIcon, children: _jsx(WriteIcon, {}) }), _jsxs("span", { children: [_jsx("strong", { children: "\u5199\u4E00\u5C01\u4FE1" }), _jsx("small", { children: "\u533F\u540D\u6216\u8D26\u53F7\u7528\u6237\u5747\u53EF\u5BC4\u51FA\uFF0C\u6210\u529F\u540E\u751F\u6210\u7F16\u53F7" })] })] }), _jsxs(Link, { to: "/find", className: styles.taskSecondary, children: [_jsx("span", { className: styles.taskIcon, children: _jsx(SearchIcon, {}) }), _jsxs("span", { children: [_jsx("strong", { children: "\u51ED\u7F16\u53F7\u67E5\u4FE1" }), _jsx("small", { children: "\u53EA\u770B\u7F16\u53F7\u5BF9\u5E94\u7684\u4E00\u5C01\uFF0C\u4E0D\u6309\u90AE\u7BB1\u53CD\u67E5\u4ED6\u4EBA\u4FE1\u4EF6" })] })] }), authenticated ? (_jsxs(Link, { to: "/inbox", className: styles.taskSecondary, children: [_jsx("span", { className: styles.taskIcon, children: _jsx(InboxIcon, {}) }), _jsxs("span", { children: [_jsx("strong", { children: "\u6211\u7684\u90AE\u7BB1" }), _jsx("small", { children: total > 0 ? `最近 ${total} 封往来，按当前邮箱筛选` : '按当前邮箱查看发出与收到的往来信件' })] })] })) : (_jsxs(Link, { to: "/login", className: styles.taskSecondary, children: [_jsx("span", { className: styles.taskIcon, children: _jsx(AccountIcon, {}) }), _jsxs("span", { children: [_jsx("strong", { children: "\u4E86\u89E3\u8D26\u53F7" }), _jsx("small", { children: "\u6CE8\u518C\u540E\u53EF\u7528\u81EA\u5DF1\u7684\u90AE\u7BB1\u67E5\u770B\u591A\u5C01\u5F80\u6765\u4FE1\u4EF6" })] })] }))] }), _jsxs("section", { className: styles.rules, "aria-labelledby": "rules-title", children: [_jsx("h2", { id: "rules-title", className: styles.rulesTitle, children: "\u4E09\u79CD\u5165\u53E3\uFF0C\u6743\u9650\u6E05\u695A" }), _jsxs("ul", { className: styles.rulesList, children: [_jsxs("li", { children: [_jsx("strong", { children: "\u5199\u4FE1" }), _jsx("span", { children: "\u586B\u5199\u6536\u4EF6\u90AE\u7BB1\u4E0E\u6B63\u6587\u5373\u53EF\u5BC4\u51FA\uFF0C\u533F\u540D\u4E0D\u8981\u6C42\u767B\u5F55\u3002" })] }), _jsxs("li", { children: [_jsx("strong", { children: "\u7F16\u53F7" }), _jsx("span", { children: "\u6BCF\u5C01\u4FE1\u6709\u552F\u4E00\u7F16\u53F7\uFF0C\u51ED\u7F16\u53F7\u53EA\u80FD\u770B\u8FD9\u4E00\u5C01\u3002" })] }), _jsxs("li", { children: [_jsx("strong", { children: "\u90AE\u7BB1" }), _jsx("span", { children: "\u6CE8\u518C\u7528\u6237\u6309\u81EA\u5DF1\u7684\u90AE\u7BB1\u67E5\u770B\u5168\u90E8\u5F80\u6765\u4FE1\u4EF6\u3002" })] })] })] })] }));
}
