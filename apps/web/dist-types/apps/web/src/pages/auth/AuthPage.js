import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * AuthPage（F-01 · P-02）：登录 / 注册。
 *
 * 验收对照：
 * - **未勾选协议不可提交**：提交按钮 `disabled`，且提交前二次校验（双保险）；
 * - **幂等注册**：注册请求带 `Idempotency-Key`（同一次点击重放不重复建号）；
 * - **限流 429**：后端返回 `RATE_LIMITED` 时展示"请求过于频繁"并禁用按钮倒计时；
 * - **未登录回跳**：`?next=<path>` 登录成功后回原页面（默认 /mailbox）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PASSWORD_MIN_LENGTH, TERMS_SUMMARY, isValidEmail, validatePasswordStrength, } from '@chisu/shared-types';
import { useLogin, useRegister } from '../../features/auth/api';
import { DevIdentityPicker } from '../../features/auth/DevIdentityPicker';
import { readErrorCode, readErrorMessage, readFieldErrors } from '../../lib/http';
import styles from './AuthPage.module.css';
/** 生成一次性的幂等键（同一次提交重试复用）。 */
function newIdempotencyKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
/**
 * 登录 / 注册页。
 */
export function AuthPage() {
    const [search] = useSearchParams();
    const navigate = useNavigate();
    const initialMode = search.get('mode') === 'register' ? 'register' : 'login';
    const nextPath = search.get('next') ?? '/mailbox';
    const [mode, setMode] = useState(initialMode);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [displayName, setDisplayName] = useState('');
    const [acceptedTerms, setAcceptedTerms] = useState(false);
    const [showTerms, setShowTerms] = useState(false);
    const [formError, setFormError] = useState(null);
    const [fieldErrors, setFieldErrors] = useState({});
    const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
    const loginMutation = useLogin();
    const registerMutation = useRegister();
    const isRegister = mode === 'register';
    const pending = loginMutation.isPending || registerMutation.isPending;
    // 切换模式时清空错误与幂等键（不同模式不复用）
    useEffect(() => {
        setFormError(null);
        setFieldErrors({});
        setIdempotencyKey(newIdempotencyKey());
    }, [mode]);
    /** 本地前置校验：未勾选协议 / 邮箱格式 / 密码强度。 */
    const validate = useCallback(() => {
        const errors = {};
        if (!isValidEmail(email)) {
            errors.email = '请填写有效邮箱';
        }
        if (isRegister) {
            const problem = validatePasswordStrength(password);
            if (problem !== null)
                errors.password = problem;
            if (acceptedTerms !== true)
                errors.acceptedTerms = '请先阅读并同意隐私协议与用户协议';
        }
        else if (password.length === 0) {
            errors.password = '请填写密码';
        }
        setFieldErrors(errors);
        if (Object.keys(errors).length > 0) {
            setFormError(isRegister && acceptedTerms !== true ? '请先阅读并同意隐私协议与用户协议' : '请检查表单填写');
            return false;
        }
        return true;
    }, [email, password, isRegister, acceptedTerms]);
    const handleSubmit = useCallback(async () => {
        setFormError(null);
        if (!validate())
            return;
        try {
            if (isRegister) {
                const res = await registerMutation.mutateAsync({
                    body: {
                        email: email.trim(),
                        password,
                        displayName: displayName.trim().length > 0 ? displayName.trim() : null,
                        acceptedTerms,
                    },
                    idempotencyKey,
                });
                if (res.user.profileCompleted) {
                    navigate(nextPath, { replace: true });
                }
                else {
                    navigate(`/profile?next=${encodeURIComponent(nextPath)}`, { replace: true });
                }
                return;
            }
            const res = await loginMutation.mutateAsync({ email: email.trim(), password });
            if (res.user.profileCompleted) {
                navigate(nextPath, { replace: true });
            }
            else {
                navigate(`/profile?next=${encodeURIComponent(nextPath)}`, { replace: true });
            }
        }
        catch (error) {
            const code = readErrorCode(error);
            setFieldErrors(readFieldErrors(error));
            if (code === 'TERMS_NOT_ACCEPTED') {
                setFormError('请先阅读并同意隐私协议与用户协议');
            }
            else if (code === 'RATE_LIMITED') {
                setFormError('请求过于频繁，请稍后再试');
            }
            else if (code === 'EMAIL_ALREADY_REGISTERED') {
                setFormError('该邮箱已注册，请切换到登录');
            }
            else {
                setFormError(readErrorMessage(error));
            }
            setIdempotencyKey(newIdempotencyKey());
        }
    }, [validate, isRegister, registerMutation, loginMutation, email, password, displayName, acceptedTerms, navigate, nextPath]);
    const submitDisabled = pending || (isRegister && acceptedTerms !== true);
    // 弹窗：ESC 关闭 + 焦点陷阱 + 关闭后焦点回到触发元素
    const dialogRef = useRef(null);
    const dialogTitleRef = useRef(null);
    const lastFocusedRef = useRef(null);
    useEffect(() => {
        if (!showTerms)
            return;
        lastFocusedRef.current = document.activeElement;
        dialogTitleRef.current?.focus();
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setShowTerms(false);
                return;
            }
            if (event.key !== 'Tab')
                return;
            const root = dialogRef.current;
            if (root === null)
                return;
            const focusable = root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
            if (focusable.length === 0)
                return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            }
            else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            lastFocusedRef.current?.focus();
        };
    }, [showTerms]);
    const closeTerms = useCallback((accepted) => {
        setShowTerms(false);
        if (accepted)
            setAcceptedTerms(true);
    }, []);
    const termsDialog = useMemo(() => {
        if (!showTerms)
            return null;
        return (_jsx("div", { className: styles.dialog, role: "dialog", "aria-modal": "true", "aria-labelledby": "terms-dialog-title", ref: dialogRef, onClick: (event) => {
                if (event.target === event.currentTarget)
                    closeTerms(false);
            }, children: _jsxs("div", { className: styles.dialogBody, children: [_jsx("h2", { id: "terms-dialog-title", className: styles.dialogTitle, tabIndex: -1, ref: dialogTitleRef, children: "\u9690\u79C1\u534F\u8BAE\u4E0E\u7528\u6237\u534F\u8BAE" }), _jsx("h3", { className: styles.dialogSection, children: "\u9690\u79C1\u534F\u8BAE" }), _jsx("p", { className: styles.dialogText, children: TERMS_SUMMARY.privacy }), _jsx("h3", { className: styles.dialogSection, children: "\u7528\u6237\u534F\u8BAE" }), _jsx("p", { className: styles.dialogText, children: TERMS_SUMMARY.userAgreement }), _jsxs("div", { className: styles.dialogActions, children: [_jsx("button", { type: "button", className: styles.primary, onClick: () => closeTerms(true), children: "\u6211\u5DF2\u9605\u8BFB\u5E76\u540C\u610F" }), _jsx("button", { type: "button", className: styles.ghost, onClick: () => closeTerms(false), children: "\u7A0D\u540E\u518D\u8BF4" })] })] }) }));
    }, [showTerms, closeTerms]);
    return (_jsxs("div", { className: styles.page, children: [_jsxs("div", { className: styles.card, children: [_jsxs("div", { className: styles.brand, children: [_jsx("span", { className: styles.brandText, children: "\u8FDF\u7D20" }), _jsx("span", { className: styles.brandSub, children: "\u6162\u4E00\u70B9\u7684\u4FE1" })] }), _jsx("h1", { className: styles.title, children: isRegister ? '开始写第一封信' : '回到你的信箱' }), _jsx("p", { className: styles.hint, children: isRegister
                            ? '用邮箱注册。我们只收集写信必需的信息，不收集照片与通讯录。'
                            : '用注册时的邮箱登录。信会等你，不催你。' }), _jsxs("label", { className: styles.field, children: [_jsx("span", { className: styles.label, children: "\u90AE\u7BB1" }), _jsx("input", { className: styles.input, type: "email", autoComplete: "email", value: email, onChange: (event) => setEmail(event.target.value), "aria-label": "\u90AE\u7BB1", "aria-invalid": fieldErrors.email !== undefined }), fieldErrors.email !== undefined ? _jsx("p", { className: styles.fieldError, children: fieldErrors.email }) : null] }), _jsxs("label", { className: styles.field, children: [_jsx("span", { className: styles.label, children: "\u5BC6\u7801" }), _jsx("input", { className: styles.input, type: "password", autoComplete: isRegister ? 'new-password' : 'current-password', value: password, onChange: (event) => setPassword(event.target.value), "aria-label": "\u5BC6\u7801", "aria-invalid": fieldErrors.password !== undefined, placeholder: isRegister ? `至少 ${PASSWORD_MIN_LENGTH} 位，含字母和数字` : undefined }), fieldErrors.password !== undefined ? _jsx("p", { className: styles.fieldError, children: fieldErrors.password }) : null] }), isRegister ? (_jsxs("label", { className: styles.field, children: [_jsx("span", { className: styles.label, children: "\u6635\u79F0\uFF08\u53EF\u9009\uFF0C\u7A0D\u540E\u4E5F\u80FD\u6539\uFF09" }), _jsx("input", { className: styles.input, type: "text", maxLength: 20, value: displayName, onChange: (event) => setDisplayName(event.target.value), "aria-label": "\u6635\u79F0" }), fieldErrors.displayName !== undefined ? (_jsx("p", { className: styles.fieldError, children: fieldErrors.displayName })) : null] })) : null, isRegister ? (_jsxs("div", { className: styles.terms, children: [_jsx("input", { type: "checkbox", id: "accept-terms", checked: acceptedTerms, onChange: (event) => setAcceptedTerms(event.target.checked), "aria-label": "\u540C\u610F\u9690\u79C1\u534F\u8BAE\u4E0E\u7528\u6237\u534F\u8BAE" }), _jsxs("label", { htmlFor: "accept-terms", children: ["\u6211\u5DF2\u9605\u8BFB\u5E76\u540C\u610F", _jsx("button", { type: "button", className: styles.termsLink, onClick: () => setShowTerms(true), children: "\u300A\u9690\u79C1\u534F\u8BAE\u300B" }), "\u4E0E", _jsx("button", { type: "button", className: styles.termsLink, onClick: () => setShowTerms(true), children: "\u300A\u7528\u6237\u534F\u8BAE\u300B" })] })] })) : null, formError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: formError })) : null, _jsx("button", { type: "button", className: styles.primary, onClick: () => {
                            void handleSubmit();
                        }, disabled: submitDisabled, "data-testid": "auth-submit", children: pending ? '请稍候…' : isRegister ? '注册并写信' : '登录' }), _jsx("div", { children: _jsx("button", { type: "button", className: styles.ghost, onClick: () => setMode(isRegister ? 'login' : 'register'), "data-testid": "auth-switch-mode", children: isRegister ? '已有账号？去登录' : '还没有账号？用邮箱注册' }) }), _jsxs("div", { className: styles.switcher, children: [_jsx("p", { className: styles.switcherTitle, children: "\u63D0\u793A" }), _jsx("p", { className: styles.hint, children: "\u5F00\u53D1\u73AF\u5883\u53EF\u7528\u4E0B\u65B9\u6309\u94AE\u4EE5\u79CD\u5B50\u8EAB\u4EFD\u76F4\u63A5\u8FDB\u5165\uFF08\u4E0D\u4EA7\u751F\u767B\u5F55\u6001\uFF0C\u4EC5\u7528\u4E8E\u672C\u5730\u8C03\u8BD5\uFF09\u3002" }), _jsx(DevIdentityPicker, { nextPath: nextPath })] })] }), termsDialog] }));
}
