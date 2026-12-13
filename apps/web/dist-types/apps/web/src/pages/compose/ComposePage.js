import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * 写信页。
 *
 * 两种身份共用同一页面，差异集中在右侧信息栏：
 * - 匿名：可关闭「提供联系邮箱」，关闭后收件人只看到「匿名访客」；
 * - 注册：发件邮箱只读，可选择是否在信中展示邮箱（关闭后展示昵称）。
 *
 * ═══ 写作 / 预览的分工 ═══
 * 写作页只给「落笔时的观感」：纸、行、字。
 * 预览页给完整的成品样式：落款、日期、附件、页码、寄往地址。
 * 两个视图共用同一张 B5 纸（同一个 size 对象），切换时纸张尺寸不变。
 *
 * ═══ 为什么用 hidden 而不是条件渲染 ═══
 * 卸载 LetterComposer 会销毁编辑器内核状态，切回时正文与撤销栈全丢。
 * 所以两个视图都常驻，用 `hidden` 切换；`[hidden]{display:none}` 在 global.css 里
 * 强制生效，否则组件的 display:grid 会盖掉它，导致两个视图同时占位、页面被撑高。
 *
 * ═══ 为什么整页限高 ═══
 * 一屏放得下一整页信纸，页面本身不出现纵向滚动条。高度由 useFitHeight 实测
 * 「页面顶部到页脚之间」的可用空间，再按比例切给纸张与侧栏。
 *
 * 字数不设上限：界面只展示已写字数，超长由后端分段存储。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AttachmentPicker } from '../../components/AttachmentPicker/AttachmentPicker';
import { LetterComposer } from '../../components/LetterComposer/LetterComposer';
import { LetterPaper } from '../../components/LetterPaper/LetterPaper';
import { readErrorMessage } from '../../lib/http';
import { countChars } from '../../lib/format';
import { LETTER_FONT_OPTIONS, useLetterFont, } from '../../features/letter-font/use-letter-font';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import { COLUMN_COUNT_OPTIONS, useColumnCount, } from '../../features/letter-font/use-column-count';
import { LETTER_LAYOUT_OPTIONS, useLetterLayout } from '../../features/letter-font/use-letter-layout';
import { DEFAULT_PAPER_FRAME, DEFAULT_PAPER_PATTERN, DEFAULT_PAPER_TINT, fitSheet, FRAME_OPTIONS, PATTERN_OPTIONS, PAPER_TINTS, paperKeyOf, sizeOf, } from '../../lib/paper-preset';
import { DEFAULT_LETTER_SIZE, LETTER_SIZE_MAX, LETTER_SIZE_MIN, LETTER_SIZE_STEP, useLetterSize, } from '../../features/letter-font/use-letter-size';
import { gapPxOf, LETTER_GAP_MAX, LETTER_GAP_MIN, LETTER_GAP_STEP, useLetterGap, } from '../../features/letter-font/use-letter-gap';
import { useCreatePublicLetter, usePublicLetter } from '../../features/letters/public-api';
import { useCurrentUser, useIsAuthenticated } from '../../features/session/use-session';
import { readDraft, useDraft, useUnloadGuard } from './useDraft';
import styles from './ComposePage.module.css';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 回信引用块的 HTML 模板。 */
function buildQuoteHtml(letterNo, excerpt) {
    const safe = excerpt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<blockquote><p>${safe}</p></blockquote><p><br></p>`;
}
/**
 * 写信页。
 */
export function ComposePage() {
    const navigate = useNavigate();
    const [search] = useSearchParams();
    const replyTo = search.get('replyTo');
    const authenticated = useIsAuthenticated();
    const user = useCurrentUser();
    const createMutation = useCreatePublicLetter();
    const { letterFont, setLetterFont } = useLetterFont();
    const { letterSize, setLetterSize } = useLetterSize();
    const { letterLayout, setLetterLayout } = useLetterLayout();
    const { columnCount, setColumnCount } = useColumnCount();
    const { letterGap, setLetterGap } = useLetterGap();
    const [title, setTitle] = useState('');
    const [toEmail, setToEmail] = useState('');
    const [contactEmail, setContactEmail] = useState('');
    const [signature, setSignature] = useState('');
    const [provideContactEmail, setProvideContactEmail] = useState(true);
    const [showEmail, setShowEmail] = useState(false);
    const [html, setHtml] = useState('');
    const [text, setText] = useState('');
    const [initialHtml, setInitialHtml] = useState(undefined);
    const [errors, setErrors] = useState({});
    const [submitError, setSubmitError] = useState(null);
    const [replyLoaded, setReplyLoaded] = useState(false);
    const [mode, setMode] = useState('write');
    const [sidePanel, setSidePanel] = useState('info');
    // 纸张拆成三个正交维度：纸色 / 框型 / 界栏。
    // 旧版是一维预设表，6 色 × 2 框型 = 14 张卡，侧栏因此出现滚动条。
    const [paperTint, setPaperTint] = useState(DEFAULT_PAPER_TINT);
    const [paperFrame, setPaperFrame] = useState(DEFAULT_PAPER_FRAME);
    const [paperPattern, setPaperPattern] = useState(DEFAULT_PAPER_PATTERN);
    const paperId = paperKeyOf(paperTint, paperFrame, paperPattern);
    const [attachments, setAttachments] = useState([]);
    // 侧栏草稿块常驻：有残留时显示恢复入口，没有时只显示保存状态
    const [storedDraftAt, setStoredDraftAt] = useState(null);
    // 纸张尺寸：由写作视图量出后回传，预览沿用同一个对象，切换视图纸张不跳。
    // 预览的工具栏更少，若各自按自身空间算，纸一定会变大。
    const [paperSize, setPaperSize] = useState(() => sizeOf(fitSheet(620, DEFAULT_LETTER_SIZE)));
    const handleSizeChange = useCallback((next) => {
        setPaperSize((prev) => prev.width === next.width && prev.height === next.height ? prev : next);
    }, []);
    // 竖排的单字步进不等于字号，必须与写作视图量同一份，否则侧栏行列数与实际纸面不一致
    const charAdvance = useCharAdvance(letterSize, letterLayout, 'var(--font-letter)');
    /** 当前纸面的网格：侧栏展示「几行 × 每行几字」。 */
    const sheetGrid = useMemo(() => fitSheet(paperSize.height, letterSize, letterLayout, charAdvance, columnCount, undefined, letterGap), [paperSize, letterSize, letterLayout, charAdvance, columnCount, letterGap]);
    // 回信：按编号拉取原信，预填收件人与引用块
    const replyQuery = usePublicLetter(replyTo);
    const fromEmail = authenticated ? user?.email ?? '当前账号邮箱' : '匿名访客';
    const ownerId = authenticated ? user?.id ?? null : null;
    // 草稿：进页面先看有没有残留，有则在侧栏给出恢复入口
    useEffect(() => {
        if (replyTo !== null)
            return; // 回信不复用旧草稿，避免引用块串味
        setStoredDraftAt(readDraft(ownerId)?.savedAt ?? null);
    }, [ownerId, replyTo]);
    const { savedAt } = useDraft({
        ownerId,
        // 有未关闭的残留草稿时暂停自动保存，避免覆盖掉待恢复的内容
        enabled: storedDraftAt === null,
        payload: { title, toEmail, contactEmail, signature, html, text },
    });
    // 有正文或收件人时拦截关闭标签页；寄出成功后组件卸载，监听自然移除
    useUnloadGuard(text.trim().length > 0 || toEmail.trim().length > 0);
    const restoreDraft = useCallback(() => {
        const stored = readDraft(ownerId);
        if (stored === null) {
            setStoredDraftAt(null);
            return;
        }
        setTitle(stored.title);
        setToEmail(stored.toEmail);
        setContactEmail(stored.contactEmail);
        setSignature(stored.signature);
        setHtml(stored.html);
        setText(stored.text);
        setInitialHtml(stored.html.length > 0 ? stored.html : undefined);
        setStoredDraftAt(null);
    }, [ownerId]);
    useEffect(() => {
        if (replyLoaded)
            return;
        if (replyTo === null)
            return;
        const letter = replyQuery.data;
        if (letter === undefined)
            return;
        setReplyLoaded(true);
        // 匿名信的 fromEmail 是「匿名访客」占位，不是有效邮箱，不能预填
        if (EMAIL_PATTERN.test(letter.fromEmail)) {
            setToEmail(letter.fromEmail);
        }
        const excerpt = letter.contentText.slice(0, 200);
        setInitialHtml(buildQuoteHtml(letter.letterNo, excerpt));
        setTitle(letter.title.length > 0 ? `回信：${letter.title}`.slice(0, 100) : '');
    }, [replyTo, replyLoaded, replyQuery.data]);
    // 注册用户默认落款取昵称；回信或草稿恢复时不覆盖已填值
    useEffect(() => {
        if (!authenticated)
            return;
        if (signature.length > 0)
            return;
        const displayName = user?.displayName ?? '';
        if (displayName.length === 0)
            return;
        setSignature(displayName);
    }, [authenticated, signature, user?.displayName]);
    /** 编辑器内容变化。 */
    const handleEditorChange = useCallback((payload) => {
        setHtml(payload.html);
        setText(payload.text);
    }, []);
    /** 提交：校验 → 发信 → 成功页。 */
    const handleSubmit = useCallback(async (event) => {
        event.preventDefault();
        setSubmitError(null);
        const nextErrors = {};
        if (!EMAIL_PATTERN.test(toEmail.trim()))
            nextErrors.toEmail = '请填写有效的收件邮箱';
        if (!authenticated && provideContactEmail) {
            if (contactEmail.trim().length === 0)
                nextErrors.contactEmail = '请填写联系邮箱，或关闭「提供联系邮箱」';
            else if (!EMAIL_PATTERN.test(contactEmail.trim()))
                nextErrors.contactEmail = '联系邮箱格式不正确';
        }
        if (text.trim().length === 0)
            nextErrors.body = '请写下正文';
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0)
            return;
        try {
            const result = await createMutation.mutateAsync({
                toEmail: toEmail.trim(),
                contactEmail: !authenticated && provideContactEmail ? contactEmail.trim() : null,
                title: title.trim().length > 0 ? title.trim() : null,
                contentText: text,
                contentHtml: html.length > 0 ? html : null,
                signature: signature.trim().length > 0 ? signature.trim() : null,
                showEmail: authenticated ? showEmail : provideContactEmail,
                replyToLetterNo: replyTo,
                attachmentIds: attachments.map((item) => item.id),
            });
            navigate(`/sent/${encodeURIComponent(result.letterNo)}`, {
                state: {
                    letterNo: result.letterNo,
                    letterId: result.letterId,
                    message: result.message,
                    anonymous: !authenticated,
                },
            });
        }
        catch (error) {
            setSubmitError(readErrorMessage(error));
        }
    }, [
        authenticated,
        contactEmail,
        createMutation,
        html,
        navigate,
        provideContactEmail,
        attachments,
        replyTo,
        showEmail,
        signature,
        text,
        title,
        toEmail,
    ]);
    const replyHint = useMemo(() => {
        if (replyTo === null)
            return null;
        if (replyQuery.isLoading)
            return '正在读取原信…';
        if (replyQuery.isError)
            return '原信读取失败，可直接填写收件邮箱。';
        return '已预填原信内容，回信将引用原文。';
    }, [replyTo, replyQuery.isError, replyQuery.isLoading]);
    const draftHint = useMemo(() => (storedDraftAt !== null ? `发现 ${formatDraftTime(storedDraftAt)} 的草稿` : null), [storedDraftAt]);
    // 有残留草稿时自动保存是暂停的（见 useDraft 的 enabled），此时报「未保存」是误导：
    // 用户当下关心的是「有东西可以恢复」，不是这一秒有没有落盘。
    const savedHint = storedDraftAt !== null ? '有待恢复的草稿' : savedAt !== null ? '草稿已保存' : '尚未开始保存';
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsx("h1", { className: styles.title, children: replyTo !== null ? '回一封信' : '写一封信' }), _jsxs("div", { className: styles.headActions, children: [_jsxs("div", { className: styles.tabs, role: "tablist", "aria-label": "\u7F16\u8F91\u6A21\u5F0F", children: [_jsx("button", { type: "button", role: "tab", "aria-selected": mode === 'write', className: mode === 'write' ? styles.tabActive : styles.tab, onClick: () => setMode('write'), children: "\u5199\u4F5C" }), _jsx("button", { type: "button", role: "tab", "aria-selected": mode === 'preview', className: mode === 'preview' ? styles.tabActive : styles.tab, onClick: () => setMode('preview'), children: "\u9884\u89C8" })] }), _jsx("span", { className: styles.roleNote, children: authenticated ? `${fromEmail} 发信` : provideContactEmail ? '匿名访客发信' : '完全匿名发信' })] })] }), replyHint !== null ? _jsx("p", { className: styles.replyHint, children: replyHint }) : null, _jsxs("div", { className: styles.body, hidden: mode !== 'write', children: [_jsx("div", { className: styles.composerColumn, children: _jsx(LetterComposer, { onChange: handleEditorChange, initialHtml: initialHtml, bodyError: errors.body, disabled: createMutation.isPending, letterSize: letterSize, letterLayout: letterLayout, columnCount: columnCount, letterGap: letterGap, paperId: paperId, onSizeChange: handleSizeChange }) }), _jsx("aside", { className: styles.side, children: _jsxs("form", { className: styles.sideCard, onSubmit: handleSubmit, noValidate: true, children: [_jsxs("div", { className: styles.draftBar, role: "status", children: [_jsx("span", { className: styles.draftState, children: savedHint }), draftHint !== null ? (_jsxs("span", { className: styles.draftActions, children: [_jsx("span", { className: styles.draftWhen, children: draftHint }), _jsx("button", { type: "button", className: styles.draftAction, onClick: restoreDraft, children: "\u6062\u590D\u8349\u7A3F" }), _jsx("button", { type: "button", className: styles.draftAction, onClick: () => setStoredDraftAt(null), children: "\u4E22\u5F03" })] })) : null] }), _jsxs("p", { className: styles.sideMeta, children: [_jsxs("span", { className: styles.sideMetaCount, children: [countChars(text), " \u5B57"] }), _jsxs("span", { className: styles.sideMetaGrid, children: [sheetGrid.lines, " ", letterLayout === 'vertical' ? '列 × 每列' : '行 × 每行', " ", sheetGrid.perLine, " \u5B57"] })] }), _jsxs("div", { className: styles.sideTabs, role: "tablist", "aria-label": "\u4FA7\u680F\u8BBE\u7F6E", children: [_jsx("button", { type: "button", role: "tab", "aria-selected": sidePanel === 'info', className: sidePanel === 'info' ? styles.sideTabActive : styles.sideTab, onClick: () => setSidePanel('info'), children: "\u4FE1\u4EF6\u4FE1\u606F" }), _jsx("button", { type: "button", role: "tab", "aria-selected": sidePanel === 'layout', className: sidePanel === 'layout' ? styles.sideTabActive : styles.sideTab, onClick: () => setSidePanel('layout'), children: "\u6392\u7248" })] }), _jsxs("div", { className: styles.sideBody, hidden: sidePanel !== 'layout', children: [_jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u6B63\u6587\u5B57\u4F53" }), _jsx("select", { className: styles.fontSelect, "aria-label": "\u6B63\u6587\u5B57\u4F53", value: letterFont, onChange: (event) => setLetterFont(event.currentTarget.value), children: ['印刷体', '手写体', '系统'].map((group) => (_jsx("optgroup", { label: group, children: LETTER_FONT_OPTIONS.filter((option) => option.group === group).map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) }, group))) }), _jsx("p", { className: styles.fontPreview, style: {
                                                        fontFamily: LETTER_FONT_OPTIONS.find((option) => option.value === letterFont)?.sampleFamily ??
                                                            'var(--font-sans)',
                                                    }, "aria-hidden": "true", children: "\u89C1\u5B57\u5982\u9762" })] }), _jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u6B63\u6587\u5B57\u53F7" }), _jsxs("div", { className: styles.sizeSlider, children: [_jsx("span", { className: styles.sizeSliderMark, "aria-hidden": "true", children: LETTER_SIZE_MIN }), _jsx("input", { type: "range", className: styles.sizeRange, min: LETTER_SIZE_MIN, max: LETTER_SIZE_MAX, step: LETTER_SIZE_STEP, value: letterSize, "aria-label": "\u6B63\u6587\u5B57\u53F7", "aria-valuetext": `${letterSize} 像素`, onChange: (event) => setLetterSize(Number(event.currentTarget.value)) }), _jsx("span", { className: styles.sizeSliderMark, "aria-hidden": "true", children: LETTER_SIZE_MAX })] }), _jsx("p", { className: styles.sizeReadout, children: _jsxs("span", { className: styles.sizeValue, children: [letterSize, " px"] }) })] }), _jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u5B57\u8DDD" }), _jsxs("div", { className: styles.sizeSlider, children: [_jsx("span", { className: styles.sizeSliderMark, "aria-hidden": "true", children: "\u7D27" }), _jsx("input", { type: "range", className: styles.sizeRange, min: LETTER_GAP_MIN, max: LETTER_GAP_MAX, step: LETTER_GAP_STEP, value: letterGap, "aria-label": "\u5B57\u8DDD", "aria-valuetext": `${gapPxOf(letterGap, letterSize)} 像素`, onChange: (event) => setLetterGap(Number(event.currentTarget.value)) }), _jsx("span", { className: styles.sizeSliderMark, "aria-hidden": "true", children: "\u758F" })] }), _jsx("p", { className: styles.sizeReadout, children: _jsxs("span", { className: styles.sizeValue, children: [gapPxOf(letterGap, letterSize), " px"] }) })] }), _jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u7EB8\u8272" }), _jsx("div", { className: styles.paperGrid, children: PAPER_TINTS.map((tint) => (_jsxs("label", { className: paperTint === tint.id ? styles.paperOptionActive : styles.paperOption, title: tint.name, children: [_jsx("input", { type: "radio", name: "paper-tint", className: styles.fontRadio, value: tint.id, "aria-label": tint.name, checked: paperTint === tint.id, onChange: () => setPaperTint(tint.id) }), _jsx("span", { className: styles.paperSwatch, style: { borderColor: tint.tint, backgroundColor: tint.bgColor }, "aria-hidden": "true" }), _jsx("span", { className: styles.fontLabel, children: tint.name })] }, tint.id))) })] }), _jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u6846\u578B" }), _jsx("div", { className: styles.sizeOptions, children: FRAME_OPTIONS.map((option) => (_jsxs("label", { className: paperFrame === option.id ? styles.sizeOptionActive : styles.sizeOption, children: [_jsx("input", { type: "radio", name: "paper-frame", className: styles.fontRadio, value: option.id, checked: paperFrame === option.id, onChange: () => setPaperFrame(option.id) }), option.name] }, option.id))) })] }), _jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u754C\u680F" }), _jsx("div", { className: styles.sizeOptions, children: PATTERN_OPTIONS.map((option) => (_jsxs("label", { className: paperPattern === option.id ? styles.sizeOptionActive : styles.sizeOption, children: [_jsx("input", { type: "radio", name: "paper-pattern", className: styles.fontRadio, value: option.id, checked: paperPattern === option.id, onChange: () => setPaperPattern(option.id) }), option.name] }, option.id))) })] }), _jsxs("fieldset", { className: styles.fontField, children: [_jsx("legend", { className: styles.label, children: "\u7248\u5F0F" }), _jsx("div", { className: styles.sizeOptions, children: LETTER_LAYOUT_OPTIONS.map((option) => (_jsxs("label", { className: letterLayout === option.value ? styles.sizeOptionActive : styles.sizeOption, children: [_jsx("input", { type: "radio", name: "letter-layout", className: styles.fontRadio, value: option.value, "aria-label": option.label, checked: letterLayout === option.value, onChange: () => setLetterLayout(option.value) }), _jsx("span", { className: option.value === 'vertical' ? styles.layoutSampleVertical : styles.layoutSample, children: "\u5B57" }), _jsx("span", { className: styles.fontLabel, children: option.label })] }, option.value))) })] }), _jsxs("fieldset", { className: styles.fontField, "aria-label": "\u6BCF\u9875\u5217\u6570", children: [_jsx("legend", { className: styles.label, children: "\u6BCF\u9875\u5217\u6570" }), _jsx("div", { className: `${styles.sizeOptions} ${styles.columnOptions}`, children: COLUMN_COUNT_OPTIONS.map((option) => (_jsxs("label", { className: columnCount === option.value ? styles.sizeOptionActive : styles.sizeOption, children: [_jsx("input", { type: "radio", name: "letter-column-count", className: styles.fontRadio, value: option.value, "aria-label": `${option.label}·${option.hint}`, checked: columnCount === option.value, onChange: () => setColumnCount(option.value) }), _jsx("span", { className: styles.columnSample, children: option.label }), _jsx("span", { className: styles.fontLabel, children: option.hint })] }, option.value))) })] })] }), _jsxs("div", { className: styles.sideBody, hidden: sidePanel !== 'info', children: [_jsxs("div", { className: styles.field, children: [_jsx("label", { className: styles.label, htmlFor: "letter-title", children: "\u6807\u9898\uFF08\u9009\u586B\uFF09" }), _jsx("input", { id: "letter-title", className: styles.input, value: title, maxLength: 100, placeholder: "\u7ED9\u8FD9\u5C01\u4FE1\u8D77\u4E2A\u540D\u5B57\uFF08\u9009\u586B\uFF09", onChange: (event) => setTitle(event.target.value) }), _jsx("p", { className: styles.hint, children: "\u4EC5\u7528\u4E8E\u4FE1\u7BB1\u4E0E\u56DE\u4FE1\u8BC6\u522B\uFF0C\u4E0D\u4F1A\u5370\u5728\u4FE1\u7EB8\u4E0A\u3002" })] }), _jsxs("div", { className: styles.field, children: [_jsx("label", { className: styles.label, htmlFor: "signature", children: "\u843D\u6B3E" }), _jsx("input", { id: "signature", className: styles.input, value: signature, maxLength: 40, placeholder: authenticated ? '默认取账号昵称' : '留空则显示「匿名访客」', onChange: (event) => setSignature(event.target.value) })] }), _jsxs("div", { className: styles.field, children: [_jsx("label", { className: styles.label, htmlFor: "from-email", children: "\u53D1\u4EF6\u90AE\u7BB1" }), _jsx("input", { id: "from-email", className: styles.input, value: fromEmail, readOnly: true }), authenticated ? (_jsxs(_Fragment, { children: [_jsxs("label", { className: styles.switchRow, children: [_jsx("input", { type: "checkbox", className: styles.switch, checked: showEmail, onChange: (event) => setShowEmail(event.target.checked) }), _jsx("span", { children: "\u5728\u4FE1\u4E2D\u663E\u793A\u90AE\u7BB1" })] }), _jsx("p", { className: styles.hint, children: "\u5173\u95ED\u540E\u6536\u4EF6\u4EBA\u770B\u5230\u843D\u6B3E\u6635\u79F0\u3002\u767B\u5F55\u72B6\u6001\u4E0B\u5BC4\u51FA\u7684\u4FE1\u4ECD\u4F1A\u8BB0\u5165\u4F60\u7684\u5F80\u6765\u3002" })] })) : (_jsxs(_Fragment, { children: [_jsxs("label", { className: styles.switchRow, children: [_jsx("input", { type: "checkbox", className: styles.switch, checked: provideContactEmail, onChange: (event) => setProvideContactEmail(event.target.checked) }), _jsx("span", { children: "\u63D0\u4F9B\u8054\u7CFB\u90AE\u7BB1" })] }), _jsx("p", { className: styles.hint, children: "\u5173\u95ED\u540E\u5BF9\u65B9\u65E0\u6CD5\u56DE\u590D\uFF0C\u4F60\u4ECD\u53EF\u7528\u7F16\u53F7\u67E5\u4FE1\u3002" })] }))] }), _jsxs("div", { className: styles.field, children: [_jsxs("label", { className: styles.label, htmlFor: "to-email", children: ["\u6536\u4EF6\u90AE\u7BB1 ", _jsx("span", { "aria-hidden": "true", children: "*" })] }), _jsx("input", { id: "to-email", className: styles.input, type: "email", value: toEmail, placeholder: "name@example.com", autoComplete: "email", "aria-invalid": errors.toEmail !== undefined, "aria-describedby": errors.toEmail !== undefined ? 'to-email-error' : undefined, onChange: (event) => setToEmail(event.target.value) }), errors.toEmail !== undefined ? (_jsx("p", { className: styles.error, id: "to-email-error", role: "alert", children: errors.toEmail })) : null] }), !authenticated && provideContactEmail ? (_jsxs("div", { className: styles.field, children: [_jsxs("label", { className: styles.label, htmlFor: "contact-email", children: ["\u8054\u7CFB\u90AE\u7BB1 ", _jsx("span", { "aria-hidden": "true", children: "*" })] }), _jsx("input", { id: "contact-email", className: styles.input, type: "email", value: contactEmail, placeholder: "\u8BA9\u5BF9\u65B9\u77E5\u9053\u56DE\u4FE1\u5730\u5740", "aria-invalid": errors.contactEmail !== undefined, "aria-describedby": errors.contactEmail !== undefined ? 'contact-email-error' : undefined, onChange: (event) => setContactEmail(event.target.value) }), _jsx("p", { className: styles.hint, children: "\u4E0D\u521B\u5EFA\u8D26\u53F7\uFF0C\u65E0\u6536\u4FE1\u7BB1\u6743\u9650\u3002" }), errors.contactEmail !== undefined ? (_jsx("p", { className: styles.error, id: "contact-email-error", role: "alert", children: errors.contactEmail })) : null] })) : null, _jsx(AttachmentPicker, { value: attachments, onChange: setAttachments, disabled: createMutation.isPending })] }), submitError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: submitError })) : null, sidePanel === 'info' ? (_jsx("div", { className: styles.actions, children: _jsx("button", { type: "submit", className: styles.primary, disabled: createMutation.isPending, children: createMutation.isPending ? '正在寄出…' : '寄出这封信' }) })) : null] }) })] }), _jsx("div", { className: styles.previewBody, hidden: mode !== 'preview', children: _jsx(LetterPaper, { contentHtml: html, contentText: text, signature: signature, createdAt: new Date().toISOString(), toEmail: toEmail.trim().length > 0 ? toEmail.trim() : '尚未填写收件邮箱', letterSize: letterSize, letterLayout: letterLayout, columnCount: columnCount, letterGap: letterGap, paperId: paperId, size: paperSize, attachments: attachments.map((item) => ({
                        id: item.id,
                        url: item.url,
                        name: item.name,
                        mimeType: '',
                        byteSize: 0,
                        width: 0,
                        height: 0,
                    })) }) })] }));
}
/** 草稿时间提示：只给到分钟，避免界面出现秒级跳动。 */
function formatDraftTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return '上次';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
