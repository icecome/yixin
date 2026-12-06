import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * LetterEditor：长信正文编辑器（纯受控组件，无自动保存逻辑）。
 *
 * 自动保存由页面通过 `useAutosave` 编排，编辑器只负责：
 * - 受控渲染标题/正文；
 * - 上报字数与变化；
 * - 保持"纸"的排版观感（衬线、行高、留白）。
 */
import { useCallback } from 'react';
import { countChars } from '../../lib/format';
import styles from './LetterEditor.module.css';
/**
 * 受控信件编辑器。
 * @param props 见 {@link LetterEditorProps}。
 */
export function LetterEditor({ subject, contentMd, onSubjectChange, onContentChange, readOnly = false, rows = 18, }) {
    const handleContent = useCallback((event) => {
        onContentChange(event.target.value);
    }, [onContentChange]);
    return (_jsxs("div", { className: styles.sheet, children: [_jsx("input", { className: styles.subject, type: "text", value: subject, placeholder: "\u7ED9\u8FD9\u5C01\u4FE1\u8D77\u4E2A\u9898\u76EE\uFF08\u53EF\u7559\u767D\uFF09", "aria-label": "\u4FE1\u4EF6\u6807\u9898", readOnly: readOnly, maxLength: 120, onChange: (event) => onSubjectChange(event.target.value) }), _jsx("textarea", { className: styles.body, value: contentMd, placeholder: '写下想说的话。\n\n不必着急，停下来的地方，我们会替你留着。', "aria-label": "\u4FE1\u4EF6\u6B63\u6587", readOnly: readOnly, rows: rows, onChange: handleContent }), _jsxs("div", { className: styles.meta, children: [_jsxs("span", { className: styles.count, children: [countChars(contentMd), " \u5B57"] }), readOnly ? _jsx("span", { className: styles.readonly, children: "\u5DF2\u5B9A\u7A3F" }) : null] })] }));
}
