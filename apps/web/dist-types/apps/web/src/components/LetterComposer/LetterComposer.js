import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * LetterComposer：写作视图（工具栏 + 信纸 + 正文 + 翻页）。
 *
 * ═══ 写作页的定位 ═══
 * 写作页只提供「落笔时的观感」：纸、界栏、字。
 * 落款、日期、附件、寄往地址属于成品信息，放在预览视图（LetterPaper）。
 *
 * ═══ 纸面与界栏怎么对齐 ═══
 * 纸张高度由 fitSheet 取整到「上下留白 + 行数 × 行距」，
 * 界栏线按行距重复绘制，起点就是内容区上边界。
 * 正文 line-height 严格等于行距，因此第 N 行文字永远落在第 N 条界栏里。
 *
 * ═══ 翻页为什么不按 HTML 切 ═══
 * contenteditable 一旦被切成多段，跨页选区、撤销栈、光标都会失效。
 * 这里保持完整一份 DOM，用「固定视口 + 按行距整数倍滚动」实现翻页：
 * 步长 = 行距 × 每页可见行数，永远是整数行，不会滚出半行。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countChars } from '../../lib/format';
import { DEFAULT_PAPER_ID, fitSheet, getPaper, LETTER_FONT_SIZE_PX, } from '../../lib/paper-preset';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import { TOOLS, ToolGlyph } from './tools';
import { useNativeAdapter } from './useNativeAdapter';
import styles from './LetterComposer.module.css';
/** 未传 size 时的回落纸面（行距 36，24 行）。 */
const FALLBACK_SHEET = fitSheet(620, 19);
/**
 * 信件编辑器。
 */
export function LetterComposer({ title, onTitleChange, onChange, initialHtml, bodyError, disabled = false, letterSize = 'md', letterLayout = 'horizontal', paperId, size, onSizeChange, }) {
    const { ref, adapter } = useNativeAdapter({ onChange });
    const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
    const bodyPx = LETTER_FONT_SIZE_PX[letterSize];
    // 纸面规格：父级给了 size 就用父级的（写作/预览共用同一张纸），否则自己量
    const measured = useSheetSize(bodyPx, letterLayout);
    // 只把高度交给 fitSheet：宽度由高度按比例派生，行数才是整数。
    // 若把「已算好的宽度」当 maxWidth 传进来，高度会被宽度反推，
    // 行数就不再整除，每页累积几像素，翻到后面文字与界栏线错位。
    const sheet = size === undefined ? measured.sheet : fitSheet(size.height, bodyPx, letterLayout);
    const slotRef = measured.slotRef;
    /** 纸面与界栏参数以 CSS 变量下发。 */
    const sheetStyle = {
        '--sheet-width': `${sheet.width}px`,
        '--sheet-height': `${sheet.height}px`,
        '--sheet-pad-x': `${sheet.padX}px`,
        '--sheet-pad-y': `${sheet.padY}px`,
        '--rule-pitch': `${sheet.pitch}px`,
        // 界栏只画到「行数 × 行距」为止：内容区通常不是行距的整数倍，
        // 铺满会多出一条不完整的格子，最后一行就没有背景线。
        '--rule-extent': `${sheet.lines * sheet.pitch}px`,
        // 正文区沿书写轴取「整行 / 整列」：标题恒占 1 行（1 列）。
        // 内容区尺寸通常不是行距的整数倍，若让正文区 flex 撑满，
        // 最后一行会被截掉一半——余量留作纸底空白，更接近真实信笺。
        '--editor-height': `${(sheet.lines - 1) * sheet.pitch}px`,
        '--editor-width': `${(sheet.lines - 1) * sheet.pitch}px`,
        '--rule-color': paper.tint,
        '--sheet-bg': paper.bgColor,
        '--letter-body-size': `${bodyPx}px`,
    };
    const [pressed, setPressed] = useState({});
    const [charCount, setCharCount] = useState(0);
    const seededRef = useRef(false);
    /** 编辑区翻页状态。 */
    const [pageIndex, setPageIndex] = useState(0);
    const [pageCount, setPageCount] = useState(1);
    /** 翻页步长（= 编辑区可见行数 × 行距），按行对齐，不会滚出半行。 */
    const pageStepRef = useRef(0);
    /** 重算总页数与当前页。竖排走水平轴，横排走垂直轴。 */
    const recalcPages = useCallback(() => {
        const node = ref.current;
        if (node === null)
            return;
        const vertical = letterLayout === 'vertical';
        const visible = vertical ? node.clientWidth : node.clientHeight;
        const scrollable = vertical ? node.scrollWidth : node.scrollHeight;
        if (visible <= 0)
            return;
        // 可见行数取整到行，步长 = 行数 × 行距，保证每次翻页都对齐界栏
        const visibleLines = Math.max(1, Math.floor(visible / sheet.pitch));
        pageStepRef.current = visibleLines * sheet.pitch;
        const total = Math.max(1, Math.ceil(scrollable / pageStepRef.current));
        setPageCount(total);
        const position = Math.abs(vertical ? node.scrollLeft : node.scrollTop);
        setPageIndex(Math.min(Math.round(position / pageStepRef.current), total - 1));
    }, [ref, letterLayout, sheet.pitch]);
    /** 翻到指定页：竖排用负的 scrollLeft（vertical-rl 的溢出在左侧）。 */
    const goToPage = useCallback((target) => {
        const node = ref.current;
        if (node === null)
            return;
        const vertical = letterLayout === 'vertical';
        const step = pageStepRef.current > 0 ? pageStepRef.current : sheet.pitch;
        const clamped = Math.max(0, Math.min(target, pageCount - 1));
        if (vertical) {
            node.scrollLeft = -clamped * step;
        }
        else {
            node.scrollTop = clamped * step;
        }
        setPageIndex(clamped);
    }, [pageCount, ref, letterLayout, sheet.pitch]);
    /** 初次挂载时写入初始内容（回信引用 / 草稿恢复）。 */
    useEffect(() => {
        if (seededRef.current)
            return;
        if (initialHtml === undefined || initialHtml.length === 0)
            return;
        seededRef.current = true;
        adapter.setHTML(initialHtml);
    }, [adapter, initialHtml]);
    /** 把纸面尺寸回传给父级，供预览视图复用。 */
    useEffect(() => {
        if (onSizeChange === undefined)
            return;
        onSizeChange({ width: sheet.width, height: sheet.height, padX: sheet.padX, padY: sheet.padY });
    }, [onSizeChange, sheet.width, sheet.height, sheet.padX, sheet.padY]);
    /** 初次挂载与版式 / 纸张 / 字号变化后重算页数。 */
    useEffect(() => {
        recalcPages();
    }, [recalcPages, letterLayout, paperId, letterSize, sheet.width, sheet.height, sheet.pitch]);
    /** 选区变化时同步工具栏按下态。 */
    useEffect(() => {
        const sync = () => {
            const next = {};
            for (const tool of TOOLS) {
                if (tool.toggle !== true)
                    continue;
                next[tool.id] = adapter.isActive(tool.id);
            }
            setPressed(next);
        };
        document.addEventListener('selectionchange', sync);
        return () => document.removeEventListener('selectionchange', sync);
    }, [adapter]);
    /** 内容变化：更新字数（不设上限）。 */
    const handleInput = useCallback((event) => {
        const node = event.currentTarget;
        const html = node.innerHTML;
        // innerText 依赖布局，jsdom 等无布局环境返回 undefined
        const text = node.innerText ?? node.textContent ?? '';
        setCharCount(countChars(text));
        onChange({ html, text });
        recalcPages();
    }, [onChange, recalcPages]);
    const tools = useMemo(() => TOOLS.filter((tool) => tool.isAvailable === undefined || tool.isAvailable(adapter.capabilities)), [adapter.capabilities]);
    return (_jsxs("section", { className: styles.shell, style: sheetStyle, "aria-label": "\u6B63\u6587\u7F16\u8F91\u5668", children: [_jsx("div", { className: styles.toolbar, role: "toolbar", "aria-label": "\u6B63\u6587\u7F16\u8F91\u5DE5\u5177\u680F", children: tools.map((tool) => (_jsx("button", { type: "button", className: styles.toolButton, "aria-label": tool.label, "aria-pressed": tool.toggle === true ? pressed[tool.id] === true : undefined, title: tool.label, disabled: disabled, onClick: () => adapter.run(tool.id), children: _jsx(ToolGlyph, { glyph: tool.glyph }) }, tool.id))) }), _jsx("div", { className: styles.slot, ref: slotRef, children: _jsxs("div", { className: styles.paper, "data-layout": letterLayout, children: [_jsxs("div", { className: styles.titleWrap, children: [_jsx("label", { className: "visually-hidden", htmlFor: "letter-title", children: "\u6807\u9898\uFF08\u9009\u586B\uFF09" }), _jsx("input", { id: "letter-title", className: styles.titleInput, value: title, maxLength: 100, placeholder: "\u6807\u9898\uFF08\u9009\u586B\uFF09", disabled: disabled, onChange: (event) => onTitleChange(event.target.value) })] }), _jsx("div", { ref: ref, className: styles.editor, contentEditable: !disabled, role: "textbox", "aria-multiline": "true", "aria-label": "\u4FE1\u4EF6\u6B63\u6587", "aria-describedby": bodyError !== undefined ? 'body-error' : undefined, "data-placeholder": "\u5199\u4E0B\u60A8\u60F3\u8BF4\u7684\u8BDD\u2026", onInput: handleInput, onScroll: recalcPages, suppressContentEditableWarning: true })] }) }), bodyError !== undefined ? (_jsx("p", { className: styles.error, id: "body-error", role: "alert", children: bodyError })) : null, pageCount > 1 ? (_jsxs("nav", { className: styles.pager, "aria-label": "\u7F16\u8F91\u533A\u7FFB\u9875", children: [_jsx("button", { type: "button", className: styles.pagerButton, disabled: pageIndex === 0, onClick: () => goToPage(pageIndex - 1), children: "\u4E0A\u4E00\u9875" }), _jsxs("span", { className: styles.pagerInfo, "aria-live": "polite", children: ["\u7B2C ", pageIndex + 1, " \u9875 / \u5171 ", pageCount, " \u9875"] }), _jsx("button", { type: "button", className: styles.pagerButton, disabled: pageIndex >= pageCount - 1, onClick: () => goToPage(pageIndex + 1), children: "\u4E0B\u4E00\u9875" })] })) : null, _jsxs("span", { className: "visually-hidden", "data-char-count": true, children: [charCount, " \u5B57 \u00B7 ", sheet.lines, " ", letterLayout === 'vertical' ? '列' : '行', " \u00D7 ", sheet.perLine, " \u5B57"] })] }));
}
