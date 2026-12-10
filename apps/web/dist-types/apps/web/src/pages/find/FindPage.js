import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 编号查信页（公共）。
 *
 * 输入完整编号 → 命中则进入单封详情；未命中给出明确错误。
 * 该页不提供任何「按邮箱搜索」入口，避免把单封只读扩展成信箱浏览。
 */
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { normalizeLetterNo } from '@chisu/shared-types';
import { readErrorMessage } from '../../lib/http';
import { usePublicLetter } from '../../features/letters/public-api';
import styles from './FindPage.module.css';
/**
 * 编号查信页。
 */
export function FindPage() {
    const navigate = useNavigate();
    const [input, setInput] = useState('');
    const [target, setTarget] = useState(null);
    const [localError, setLocalError] = useState(null);
    // 命中后才发起查询；未命中不请求，避免无意义网络往返。
    const letterQuery = usePublicLetter(target);
    const handleSubmit = useCallback((event) => {
        event.preventDefault();
        setLocalError(null);
        const normalized = normalizeLetterNo(input);
        if (normalized.length === 0) {
            setLocalError('请输入信件编号');
            return;
        }
        setTarget(normalized);
    }, [input]);
    // 查询成功 → 直接进入详情（replace 保留返回路径由详情页处理）
    if (letterQuery.isSuccess && target !== null) {
        navigate(`/letter/${encodeURIComponent(target)}`, { replace: true });
    }
    const queryError = letterQuery.isError ? readErrorMessage(letterQuery.error) : null;
    return (_jsx("div", { className: styles.page, children: _jsxs("section", { className: styles.panel, "aria-labelledby": "find-title", children: [_jsx("p", { className: styles.eyebrow, children: "LETTER NUMBER" }), _jsx("h1", { id: "find-title", className: styles.title, children: "\u51ED\u7F16\u53F7\u67E5\u4FE1" }), _jsx("p", { className: styles.lead, children: "\u8F93\u5165\u5B8C\u6574\u4FE1\u4EF6\u7F16\u53F7\uFF0C\u53EA\u67E5\u770B\u7F16\u53F7\u5BF9\u5E94\u7684\u90A3\u4E00\u5C01\u4FE1\u3002" }), _jsxs("form", { className: styles.form, onSubmit: handleSubmit, noValidate: true, children: [_jsx("label", { className: "visually-hidden", htmlFor: "letter-no", children: "\u4FE1\u4EF6\u7F16\u53F7" }), _jsx("input", { id: "letter-no", className: styles.input, value: input, placeholder: "\u4F8B\u5982 YX-20261210-A7K9", autoComplete: "off", spellCheck: false, "aria-invalid": localError !== null || queryError !== null, "aria-describedby": "find-hint", onChange: (event) => setInput(event.target.value) }), _jsx("button", { type: "submit", className: styles.primary, disabled: letterQuery.isFetching, children: letterQuery.isFetching ? '正在查找…' : '查找信件' })] }), _jsx("p", { className: styles.hint, id: "find-hint", children: "\u7F16\u53F7\u683C\u5F0F\uFF1AYX-YYYYMMDD-XXXX\u3002\u5927\u5C0F\u5199\u4E0D\u654F\u611F\uFF0C\u81EA\u52A8\u53BB\u9664\u7A7A\u683C\u3002" }), localError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: localError })) : null, queryError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: queryError })) : null] }) }));
}
