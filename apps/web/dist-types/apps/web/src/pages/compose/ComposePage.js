import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 写信页：中心正文编辑器 + 右侧信息栏。
 *
 * 两种身份共用同一页面：
 * - 匿名：收件邮箱必填，联系邮箱选填，寄出后得到编号；
 * - 注册：发件邮箱自动带入账号邮箱，寄出的信进入当前邮箱的往来列表。
 *
 * 编辑器当前是受控富文本位（contenteditable），工具栏状态由选区实时同步；
 * 生产可整体替换为 Tiptap（保持同一 onHtmlChange / onTextChange 契约即可）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { countChars } from '../../lib/format';
import { readErrorMessage } from '../../lib/http';
import { useCreatePublicLetter } from '../../features/letters/public-api';
import { useCurrentUser, useIsAuthenticated } from '../../features/session/use-session';
import styles from './ComposePage.module.css';
const TOOLS = [
    { command: 'bold', label: '加粗', toggle: true, glyph: 'bold' },
    { command: 'italic', label: '斜体', toggle: true, glyph: 'italic' },
    { command: 'underline', label: '下划线', toggle: true, glyph: 'underline' },
    { command: 'insertUnorderedList', label: '项目符号', toggle: true, glyph: 'ul' },
    { command: 'insertOrderedList', label: '编号列表', toggle: true, glyph: 'ol' },
    { command: 'formatBlock', label: '引用', value: 'blockquote', toggle: true, glyph: 'quote' },
    { command: 'undo', label: '撤销', glyph: 'undo' },
    { command: 'redo', label: '重做', glyph: 'redo' },
];
/** 工具栏图标（统一 18px / 1.6 stroke）。 */
function ToolGlyph({ glyph }) {
    switch (glyph) {
        case 'bold':
            return _jsx("strong", { "aria-hidden": "true", children: "B" });
        case 'italic':
            return _jsx("em", { "aria-hidden": "true", children: "I" });
        case 'underline':
            return _jsx("u", { "aria-hidden": "true", children: "U" });
        case 'ul':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("circle", { cx: "5", cy: "7", r: "1" }), _jsx("circle", { cx: "5", cy: "12", r: "1" }), _jsx("circle", { cx: "5", cy: "17", r: "1" }), _jsx("path", { d: "M9 7h11M9 12h11M9 17h11" })] }));
        case 'ol':
            return (_jsx("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: _jsx("path", { d: "M4 6h1v5M3 17h3l-3 3h3M9 7h11M9 12h11M9 17h11" }) }));
        case 'quote':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("path", { d: "M7 7h5v5H7zM13 7h5v5h-5z" }), _jsx("path", { d: "M7 12c0 3 2 5 5 5" })] }));
        case 'undo':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("path", { d: "M9 7 4 12l5 5" }), _jsx("path", { d: "M4 12h10a6 6 0 0 1 6 6" })] }));
        case 'redo':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("path", { d: "m15 7 5 5-5 5" }), _jsx("path", { d: "M20 12H10a6 6 0 0 0-6 6" })] }));
        default:
            return null;
    }
}
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * 写信页。
 */
export function ComposePage() {
    const navigate = useNavigate();
    const authenticated = useIsAuthenticated();
    const user = useCurrentUser();
    const createMutation = useCreatePublicLetter();
    const editorRef = useRef(null);
    const [title, setTitle] = useState('');
    const [toEmail, setToEmail] = useState('');
    const [contactEmail, setContactEmail] = useState('');
    const [html, setHtml] = useState('');
    const [text, setText] = useState('');
    const [pressed, setPressed] = useState({});
    const [errors, setErrors] = useState({});
    const [submitError, setSubmitError] = useState(null);
    const fromEmail = authenticated ? user?.email ?? '当前账号邮箱' : '匿名访客';
    const charCount = useMemo(() => countChars(text), [text]);
    /** 同步工具栏按下态：读当前选区状态，而不是简单取反。 */
    const syncPressed = useCallback(() => {
        const next = {};
        for (const tool of TOOLS) {
            if (tool.toggle !== true)
                continue;
            if (tool.command === 'formatBlock') {
                next[tool.label] = document.queryCommandValue('formatBlock').toLowerCase() === 'blockquote';
            }
            else {
                next[tool.label] = document.queryCommandState(tool.command);
            }
        }
        setPressed(next);
    }, []);
    useEffect(() => {
        document.addEventListener('selectionchange', syncPressed);
        return () => document.removeEventListener('selectionchange', syncPressed);
    }, [syncPressed]);
    /** 编辑器内容变化：同时更新纯文本快照（提交与字数都用它）。 */
    const handleInput = useCallback(() => {
        const node = editorRef.current;
        if (node === null)
            return;
        setHtml(node.innerHTML);
        setText(node.innerText);
        syncPressed();
    }, [syncPressed]);
    /** 执行工具栏命令。 */
    const runCommand = useCallback((tool) => {
        const node = editorRef.current;
        if (node === null)
            return;
        node.focus();
        document.execCommand(tool.command, false, tool.value ?? undefined);
        handleInput();
    }, [handleInput]);
    /** 提交：校验 → 发信 → 成功页。 */
    const handleSubmit = useCallback(async (event) => {
        event.preventDefault();
        setSubmitError(null);
        const nextErrors = {};
        if (!EMAIL_PATTERN.test(toEmail.trim()))
            nextErrors.toEmail = '请填写有效的收件邮箱';
        if (!authenticated && contactEmail.trim().length > 0 && !EMAIL_PATTERN.test(contactEmail.trim())) {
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
                contactEmail: authenticated ? null : contactEmail.trim().length > 0 ? contactEmail.trim() : null,
                title: title.trim().length > 0 ? title.trim() : null,
                contentText: text.trim(),
                contentHtml: html.length > 0 ? html : null,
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
    }, [authenticated, contactEmail, createMutation, html, navigate, text, title, toEmail]);
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsxs("div", { children: [_jsx("h1", { className: styles.title, children: "\u5199\u4E00\u5C01\u4FE1" }), _jsx("p", { className: styles.lead, children: "\u6B63\u6587\u5199\u5728\u4E2D\u95F4\uFF0C\u6536\u4EF6\u4FE1\u606F\u653E\u5728\u53F3\u4FA7\u3002" })] }), _jsx("span", { className: styles.roleNote, children: authenticated ? `${fromEmail} 发信` : '匿名访客发信' })] }), _jsxs("div", { className: styles.layout, children: [_jsxs("section", { className: styles.editorShell, "aria-label": "\u6B63\u6587\u7F16\u8F91\u5668", children: [_jsxs("div", { className: styles.toolbar, role: "toolbar", "aria-label": "\u6B63\u6587\u7F16\u8F91\u5DE5\u5177\u680F", children: [TOOLS.map((tool) => (_jsx("button", { type: "button", className: styles.toolButton, "aria-label": tool.label, "aria-pressed": tool.toggle === true ? pressed[tool.label] === true : undefined, title: tool.label, onClick: () => runCommand(tool), children: _jsx(ToolGlyph, { glyph: tool.glyph }) }, tool.label))), _jsx("span", { className: styles.toolNote, children: "\u5BCC\u6587\u672C\u7F16\u8F91\u4F4D \u00B7 \u53EF\u66FF\u6362\u4E3A Tiptap" })] }), _jsxs("div", { className: styles.titleWrap, children: [_jsx("label", { className: "visually-hidden", htmlFor: "letter-title", children: "\u6807\u9898\uFF08\u9009\u586B\uFF09" }), _jsx("input", { id: "letter-title", className: styles.titleInput, value: title, maxLength: 100, placeholder: "\u6807\u9898\uFF08\u9009\u586B\uFF09", onChange: (event) => setTitle(event.target.value) })] }), _jsx("div", { ref: editorRef, className: styles.editor, contentEditable: true, role: "textbox", "aria-multiline": "true", "aria-label": "\u4FE1\u4EF6\u6B63\u6587", "aria-describedby": errors.body !== undefined ? 'body-error' : undefined, "data-placeholder": "\u5199\u4E0B\u60A8\u60F3\u8BF4\u7684\u8BDD\u2026", onInput: handleInput, suppressContentEditableWarning: true }), _jsxs("div", { className: styles.editorFooter, children: [_jsxs("span", { className: styles.count, children: [charCount, " / 5000"] }), errors.body !== undefined ? (_jsx("span", { className: styles.error, id: "body-error", role: "alert", children: errors.body })) : null] })] }), _jsx("aside", { className: styles.side, children: _jsxs("form", { className: styles.sideCard, onSubmit: handleSubmit, noValidate: true, children: [_jsx("h2", { className: styles.sideTitle, children: "\u4FE1\u4EF6\u4FE1\u606F" }), _jsxs("div", { className: styles.field, children: [_jsx("label", { className: styles.label, htmlFor: "from-email", children: "\u53D1\u4EF6\u90AE\u7BB1" }), _jsx("input", { id: "from-email", className: styles.input, value: fromEmail, readOnly: true }), _jsx("p", { className: styles.hint, children: authenticated ? '账号邮箱自动带入，寄出后进入当前邮箱往来。' : '匿名显示为「匿名访客」，可填联系邮箱作为回信线索。' })] }), _jsxs("div", { className: styles.field, children: [_jsxs("label", { className: styles.label, htmlFor: "to-email", children: ["\u6536\u4EF6\u90AE\u7BB1 ", _jsx("span", { "aria-hidden": "true", children: "*" })] }), _jsx("input", { id: "to-email", className: styles.input, type: "email", value: toEmail, placeholder: "name@example.com", autoComplete: "email", "aria-invalid": errors.toEmail !== undefined, "aria-describedby": errors.toEmail !== undefined ? 'to-email-error' : undefined, onChange: (event) => setToEmail(event.target.value) }), errors.toEmail !== undefined ? (_jsx("p", { className: styles.error, id: "to-email-error", role: "alert", children: errors.toEmail })) : null] }), !authenticated ? (_jsxs("div", { className: styles.field, children: [_jsx("label", { className: styles.label, htmlFor: "contact-email", children: "\u8054\u7CFB\u90AE\u7BB1\uFF08\u9009\u586B\uFF09" }), _jsx("input", { id: "contact-email", className: styles.input, type: "email", value: contactEmail, placeholder: "\u8BA9\u5BF9\u65B9\u77E5\u9053\u56DE\u4FE1\u5730\u5740", "aria-invalid": errors.contactEmail !== undefined, "aria-describedby": errors.contactEmail !== undefined ? 'contact-email-error' : undefined, onChange: (event) => setContactEmail(event.target.value) }), _jsx("p", { className: styles.hint, children: "\u4E0D\u521B\u5EFA\u8D26\u53F7\uFF0C\u4E5F\u4E0D\u8D4B\u4E88\u6536\u4FE1\u7BB1\u6743\u9650\u3002" }), errors.contactEmail !== undefined ? (_jsx("p", { className: styles.error, id: "contact-email-error", role: "alert", children: errors.contactEmail })) : null] })) : null, _jsxs("div", { className: styles.stampBox, children: [_jsx("span", { className: styles.stampLabel, children: "LETTER NO." }), _jsx("span", { className: styles.stampValue, children: "YX-YYYYMMDD-XXXX" }), _jsx("p", { className: styles.hint, children: "\u5BC4\u51FA\u540E\u81EA\u52A8\u751F\u6210\u552F\u4E00\u7F16\u53F7\u3002" })] }), submitError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: submitError })) : null, _jsxs("div", { className: styles.actions, children: [_jsx("button", { type: "submit", className: styles.primary, disabled: createMutation.isPending, children: createMutation.isPending ? '正在寄出…' : '寄出这封信' }), _jsx(Link, { to: "/", className: styles.ghost, children: "\u8FD4\u56DE\u9996\u9875" })] })] }) })] })] }));
}
