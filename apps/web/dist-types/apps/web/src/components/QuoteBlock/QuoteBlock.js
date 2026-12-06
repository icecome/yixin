import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
/**
 * QuoteBlock：回信中的引用块（F-07 要求"默认折叠"）。
 *
 * 用原生 `<details>` 实现折叠，天然支持键盘与无障碍，
 * 默认 `open=false`，展开后显示引用原文摘要。
 */
import styles from './QuoteBlock.module.css';
/**
 * 渲染默认折叠的引用块。
 * @param props 见 {@link QuoteBlockProps}。
 */
export function QuoteBlock({ excerpt, sourceLetterId, subject }) {
    // 引用行去掉 markdown 引用前缀（`> `），只保留原话。
    const lines = excerpt
        .split('\n')
        .map((line) => line.replace(/^>\s?/, '').trim())
        .filter((line) => line.length > 0);
    return (_jsxs("details", { className: styles.details, "data-testid": "quote-block", children: [_jsxs("summary", { className: styles.summary, children: [_jsxs("span", { className: styles.summaryText, children: ["\u5F15\u7528", subject !== null && subject !== undefined && subject.length > 0 ? `《${subject}》` : '原信', lines.length > 0 ? `（${lines.length} 行）` : ''] }), _jsx("span", { className: styles.chevron, "aria-hidden": "true" })] }), _jsx("blockquote", { className: styles.quote, children: lines.length === 0 ? (_jsx("p", { className: styles.line, children: "\uFF08\u539F\u4FE1\u6458\u8981\u4E3A\u7A7A\uFF09" })) : (lines.map((line, index) => (
                // 引用行按顺序渲染，重复行用索引做 key 可接受（列表不可重排）。
                _jsx("p", { className: styles.line, children: line }, `${index}-${line}`)))) }), sourceLetterId !== null && sourceLetterId !== undefined && sourceLetterId.length > 0 ? (_jsx("a", { className: styles.link, href: `/letters/${sourceLetterId}`, children: "\u67E5\u770B\u539F\u4FE1" })) : null] }));
}
