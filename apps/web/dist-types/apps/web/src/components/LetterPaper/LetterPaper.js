import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * LetterPaper：预览视图（完整成品样式 + 分页 + 翻页）。
 *
 * ═══ 与写作页的分工 ═══
 * 写作页只给落笔观感；这里是「寄出去的样子」：
 * 落款、日期、附件、寄往地址、页码，一页一张纸。
 *
 * ═══ 纸面与界栏怎么对齐 ═══
 * 与写作页同一套 Sheet：纸高 = 上下留白 + 行数 × 行距，
 * 界栏线按行距重复绘制，正文 line-height 等于行距，
 * 因此第 N 行文字永远落在第 N 条界栏里。
 *
 * ═══ 为什么正文不会超出界栏 ═══
 * 分页容量由 textGrid 给出（可用行数 × 每行字数），标题占一行时首页少一行。
 * 超长块按字符切分并包回同名标签，所以每页正文严格不超过可用行数。
 */
import { useMemo, useState } from 'react';
import { formatFullDateTime } from '../../lib/format';
import { DEFAULT_PAPER_ID, fitSheet, getPaper, LETTER_FONT_SIZE_PX, } from '../../lib/paper-preset';
import { paginateLetter } from '../../lib/paginate';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import styles from './LetterPaper.module.css';
export function LetterPaper({ title, contentHtml, contentText, signature, createdAt, toEmail, attachments = [], letterSize, letterLayout, paperId, size, }) {
    const [pageIndex, setPageIndex] = useState(0);
    const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
    const bodyPx = LETTER_FONT_SIZE_PX[letterSize];
    // 自己量槽位：预览没有工具栏，可用高度更大，纸也更大
    const measured = useSheetSize(bodyPx, letterLayout);
    // 与写作页同一套规格：纸高取整到整数行，行距由字号决定
    const sheet = useMemo(() => {
        // 与写作页同源：只用高度推导，保证行数整除、分页与界栏对齐
        if (size === undefined)
            return measured.sheet;
        return fitSheet(size.height, bodyPx, letterLayout);
    }, [size, measured.sheet, bodyPx, letterLayout]);
    const hasTitle = title.trim().length > 0;
    const pages = useMemo(() => paginateLetter(contentHtml, contentText, sheet, hasTitle), [contentHtml, contentText, sheet, hasTitle]);
    // 内容变短后页码可能越界，钳制到最后一页
    const safeIndex = Math.min(pageIndex, pages.length - 1);
    const current = pages[safeIndex];
    const isFirst = safeIndex === 0;
    const isLast = safeIndex === pages.length - 1;
    const sheetStyle = {
        '--sheet-width': `${sheet.width}px`,
        '--sheet-height': `${sheet.height}px`,
        '--sheet-pad-x': `${sheet.padX}px`,
        '--sheet-pad-y': `${sheet.padY}px`,
        '--rule-pitch': `${sheet.pitch}px`,
        // 界栏只画到「行数 × 行距」为止，避免最后一条线被内容区截断
        '--rule-extent': `${sheet.lines * sheet.pitch}px`,
        // 正文区取整行 / 整列：有标题时标题占 1 行（1 列）
        '--body-height': `${(hasTitle ? sheet.lines - 1 : sheet.lines) * sheet.pitch}px`,
        '--body-width': `${(hasTitle ? sheet.lines - 1 : sheet.lines) * sheet.pitch}px`,
        '--rule-color': paper.tint,
        '--sheet-bg': paper.bgColor,
        '--letter-body-size': `${bodyPx}px`,
    };
    return (_jsxs("div", { className: styles.frame, children: [_jsx("div", { className: styles.slot, ref: measured.slotRef, children: _jsxs("article", { className: styles.paper, style: sheetStyle, "data-layout": letterLayout, children: [isFirst && hasTitle ? _jsx("h2", { className: styles.title, children: title }) : null, current.html.length > 0 ? (
                        // 分页片段来自服务端清洗后的 HTML，或写信页本地 contenteditable 输出
                        _jsx("div", { className: styles.body, dangerouslySetInnerHTML: { __html: current.html } })) : (_jsx("div", { className: styles.body, children: current.text })), isLast ? (_jsxs("div", { className: styles.lastPage, children: [attachments.length > 0 ? (_jsx("ul", { className: styles.attachments, children: attachments.map((item) => (_jsx("li", { children: _jsx("img", { className: styles.attachmentImage, src: item.url, alt: item.name }) }, item.id))) })) : null, _jsxs("div", { className: styles.closing, children: [signature !== null && signature.trim().length > 0 ? (_jsx("p", { className: styles.signature, children: signature })) : null, _jsx("p", { className: styles.date, children: formatFullDateTime(createdAt) })] }), _jsxs("footer", { className: styles.footer, children: ["\u5BC4\u5F80 ", toEmail] })] })) : null] }) }), pages.length > 1 ? (_jsxs("nav", { className: styles.pager, "aria-label": "\u4FE1\u7EB8\u7FFB\u9875", children: [_jsx("button", { type: "button", className: styles.pagerButton, disabled: isFirst, onClick: () => setPageIndex(Math.max(0, safeIndex - 1)), children: "\u4E0A\u4E00\u9875" }), _jsxs("span", { className: styles.pagerInfo, "aria-live": "polite", children: ["\u7B2C ", safeIndex + 1, " \u9875 / \u5171 ", pages.length, " \u9875"] }), _jsx("button", { type: "button", className: styles.pagerButton, disabled: isLast, onClick: () => setPageIndex(Math.min(pages.length - 1, safeIndex + 1)), children: "\u4E0B\u4E00\u9875" })] })) : null] }));
}
