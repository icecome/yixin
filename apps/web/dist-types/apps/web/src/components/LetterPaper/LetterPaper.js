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
 * 分页容量由 textGrid 给出（可用行数 × 每行字数），版心已不含标题带。
 * 超长块按字符切分并包回同名标签，所以每页正文严格不超过可用行数。
 */
import { useMemo, useState } from 'react';
import { formatFullDateTime } from '../../lib/format';
import { DEFAULT_GAP_RATIO, DEFAULT_PAPER_ID, fitSheet, FRAME_GAP, FRAME_INNER, FRAME_WIDTH, getPaper, RULE_WIDTH, ruleExtentOf, } from '../../lib/paper-preset';
import { paginateLetter } from '../../lib/paginate';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import { DEFAULT_COLUMN_COUNT, } from '../../features/letter-font/use-column-count';
import styles from './LetterPaper.module.css';
export function LetterPaper({ contentHtml, contentText, signature, createdAt, toEmail, attachments = [], letterSize, letterLayout, columnCount = DEFAULT_COLUMN_COUNT, letterGap = DEFAULT_GAP_RATIO, paperId, size, }) {
    const [pageIndex, setPageIndex] = useState(0);
    const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
    const bodyPx = letterSize;
    // 一个汉字的实际步进：横排 = 字号；竖排由字体竖排度量决定
    const charAdvance = useCharAdvance(bodyPx, letterLayout, 'var(--font-letter)');
    // 自己量槽位：预览没有工具栏，可用高度更大，纸也更大
    const measured = useSheetSize(bodyPx, letterLayout, charAdvance);
    // 与写作页同一套规格：纸高取整到整数行，行距由字号决定
    const sheet = useMemo(() => {
        // 与写作页同源：只用高度推导，保证行数整除、分页与界栏对齐。
        // 列数只影响竖排；从同一高度重建，写作与预览始终是同一张纸。
        return fitSheet(size?.height ?? measured.sheet.height, bodyPx, letterLayout, charAdvance, columnCount, paper.frame, letterGap);
    }, [size, measured.sheet.height, bodyPx, letterLayout, charAdvance, columnCount, paper.frame, letterGap]);
    // 标题不在纸面渲染，版心与界栏从纸面四边留白内缘起算。
    const pages = useMemo(() => paginateLetter(contentHtml, contentText, sheet), [contentHtml, contentText, sheet]);
    // 内容变短后页码可能越界，钳制到最后一页
    const safeIndex = Math.min(pageIndex, pages.length - 1);
    const current = pages[safeIndex];
    const isFirst = safeIndex === 0;
    const isLast = safeIndex === pages.length - 1;
    const sheetStyle = {
        '--sheet-width': `${sheet.width}px`,
        '--sheet-height': `${sheet.height}px`,
        '--rule-pitch': `${sheet.pitch}px`,
        // 界栏只画内部 N−1 条，末边界交给框线，避免末线与外框 / 内框紧贴多一条线
        '--rule-extent': `${ruleExtentOf(sheet)}px`,
        // 正文区取整行 / 整列：inkHeight / inkWidth 已是纯版心，不再扣标题带。
        '--body-height': `${sheet.inkHeight}px`,
        '--body-width': `${sheet.inkWidth}px`,
        // 与写作视图同名的一整套契约变量（editor 别名供渲染层统一消费）
        '--editor-height': `${sheet.inkHeight}px`,
        '--editor-width': `${sheet.inkWidth}px`,
        // 框线内缩：纸边到框线的距离，四边恒等（旧四边变量保留兼容）
        '--frame-inset': `${sheet.gutter}px`,
        '--frame-inset-top': `${sheet.frameInsetTop}px`,
        '--frame-inset-bottom': `${sheet.frameInsetBottom}px`,
        '--frame-inset-left': `${sheet.frameInsetLeft}px`,
        '--frame-inset-right': `${sheet.frameInsetRight}px`,
        // 几何预算按单线框算；双线框在 ::before 内部自行容纳，不挤压正文
        '--frame-band': `${sheet.frameBand}px`,
        // 外框比界栏粗：信笺的框线总是比内线醒目
        '--frame-width': `${FRAME_WIDTH}px`,
        // 双线内框宽 / 粗细框间隙 / 内部界栏线宽：与几何内核同口径下发
        '--frame-inner': `${FRAME_INNER}px`,
        '--frame-gap': `${FRAME_GAP}px`,
        '--rule-width': `${RULE_WIDTH}px`,
        // 版心内衬恒为 0：界栏网格原点贴住框内缘，首末行 / 列与中间等距
        '--content-padding': `${sheet.contentPadding}px`,
        // 版心居中偏移（沿书写轴）：pitch 量化后的余量均分到两端。
        // 只作用于书写轴的垂直方向，不影响每行字数；
        // 正文（.editor 的 justify-content: center）与界栏（background-position）
        // 各自消费同一个值，两者始终对齐。
        '--content-offset': `${sheet.contentOffset}px`,
        // 正方形字格：边长 = charStep，字在格内居中，光标完整覆盖一格
        '--cell-size': `${sheet.cellSize}px`,
        // 每字步进（= 字格边长）：由有效跨度 / 格数精确等分
        '--char-step': `${sheet.charStep}px`,
        // 字距补偿（横竖排统一）：charStep − 实测字宽，加到 letter-spacing
        '--letter-spacing': `${sheet.letterSpacing}px`,
        // 首字在字格内的居中偏移：letterSpacing / 2
        '--cell-lead': `${sheet.cellLead}px`,
        // 版心边缘到首字格的留白：首末字不贴框线
        '--edge-pad': `${sheet.edgePad}px`,
        // 实测字宽
        '--char-advance': `${charAdvance}px`,
        // 兼容旧字段：竖排字距 = 新字距补偿
        '--vertical-letter-spacing': `${sheet.verticalLetterSpacing}px`,
        '--rule-color': paper.tint,
        '--sheet-bg': paper.bgColor,
        '--letter-body-size': `${bodyPx}px`,
        // 墨色可由纸张预设覆盖（深色纸需要浅色字）；默认近黑。
        // 不用主题前景色：暗色主题下纸面仍是浅色，主题色会变成浅字浅纸。
        '--letter-ink': paper.ink ?? '#1a1a1a',
    };
    return (_jsxs("div", { className: styles.frame, children: [_jsx("div", { className: styles.slot, ref: measured.slotRef, children: _jsxs("article", { className: styles.paper, style: sheetStyle, "data-layout": letterLayout, "data-frame": paper.frame, "data-pattern": paper.pattern ?? 'ruled', children: [current.html.length > 0 ? (
                        // 分页片段来自服务端清洗后的 HTML，或写信页网格内核输出的白名单 HTML
                        _jsx("div", { className: styles.body, dangerouslySetInnerHTML: { __html: current.html } })) : (_jsx("div", { className: styles.body, children: current.text })), isLast ? (_jsxs("div", { className: styles.lastPage, children: [attachments.length > 0 ? (_jsx("ul", { className: styles.attachments, children: attachments.map((item) => (_jsx("li", { children: _jsx("img", { className: styles.attachmentImage, src: item.url, alt: item.name }) }, item.id))) })) : null, _jsxs("div", { className: styles.closing, children: [signature !== null && signature.trim().length > 0 ? (_jsx("p", { className: styles.signature, children: signature })) : null, _jsx("p", { className: styles.date, children: formatFullDateTime(createdAt) })] }), _jsxs("footer", { className: styles.footer, children: ["\u5BC4\u5F80 ", toEmail] })] })) : null] }) }), (_jsxs("nav", { className: styles.pager, "aria-label": "\u4FE1\u7EB8\u7FFB\u9875", children: [_jsx("button", { type: "button", className: styles.pagerButton, disabled: isFirst || pages.length <= 1, onClick: () => setPageIndex(Math.max(0, safeIndex - 1)), children: "\u4E0A\u4E00\u9875" }), _jsxs("span", { className: styles.pagerInfo, "aria-live": "polite", children: ["\u7B2C ", safeIndex + 1, " \u9875 / \u5171 ", pages.length, " \u9875"] }), _jsx("button", { type: "button", className: styles.pagerButton, disabled: pages.length <= 1 || isLast, onClick: () => setPageIndex(Math.min(pages.length - 1, safeIndex + 1)), children: "\u4E0B\u4E00\u9875" })] }))] }));
}
