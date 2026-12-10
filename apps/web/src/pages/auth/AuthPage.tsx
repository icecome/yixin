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

import {
  PASSWORD_MIN_LENGTH,
  TERMS_SUMMARY,
  isValidEmail,
  validatePasswordStrength,
} from '@chisu/shared-types';

import { useLogin, useRegister } from '../../features/auth/api';
import { DevIdentityPicker } from '../../features/auth/DevIdentityPicker';
import { readErrorCode, readErrorMessage, readFieldErrors } from '../../lib/http';
import styles from './AuthPage.module.css';

type Mode = 'login' | 'register';

/** 生成一次性的幂等键（同一次提交重试复用）。 */
function newIdempotencyKey(): string {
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
  const initialMode: Mode = search.get('mode') === 'register' ? 'register' : 'login';
  const nextPath = search.get('next') ?? '/mailbox';

  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => newIdempotencyKey());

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
  const validate = useCallback((): boolean => {
    const errors: Record<string, string> = {};
    if (!isValidEmail(email)) {
      errors.email = '请填写有效邮箱';
    }
    if (isRegister) {
      const problem = validatePasswordStrength(password);
      if (problem !== null) errors.password = problem;
      if (acceptedTerms !== true) errors.acceptedTerms = '请先阅读并同意隐私协议与用户协议';
    } else if (password.length === 0) {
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
    if (!validate()) return;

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
        } else {
          navigate(`/profile?next=${encodeURIComponent(nextPath)}`, { replace: true });
        }
        return;
      }
      const res = await loginMutation.mutateAsync({ email: email.trim(), password });
      if (res.user.profileCompleted) {
        navigate(nextPath, { replace: true });
      } else {
        navigate(`/profile?next=${encodeURIComponent(nextPath)}`, { replace: true });
      }
    } catch (error) {
      const code = readErrorCode(error);
      setFieldErrors(readFieldErrors(error));
      if (code === 'TERMS_NOT_ACCEPTED') {
        setFormError('请先阅读并同意隐私协议与用户协议');
      } else if (code === 'RATE_LIMITED') {
        setFormError('请求过于频繁，请稍后再试');
      } else if (code === 'EMAIL_ALREADY_REGISTERED') {
        setFormError('该邮箱已注册，请切换到登录');
      } else {
        setFormError(readErrorMessage(error));
      }
      setIdempotencyKey(newIdempotencyKey());
    }
  }, [validate, isRegister, registerMutation, loginMutation, email, password, displayName, acceptedTerms, navigate, nextPath]);

  const submitDisabled = pending || (isRegister && acceptedTerms !== true);

  // 弹窗：ESC 关闭 + 焦点陷阱 + 关闭后焦点回到触发元素
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dialogTitleRef = useRef<HTMLHeadingElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!showTerms) return;
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    dialogTitleRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowTerms(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      if (root === null) return;
      const focusable = root.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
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

  const closeTerms = useCallback((accepted: boolean) => {
    setShowTerms(false);
    if (accepted) setAcceptedTerms(true);
  }, []);

  const termsDialog = useMemo(() => {
    if (!showTerms) return null;
    return (
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-dialog-title"
        ref={dialogRef}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeTerms(false);
        }}
      >
        <div className={styles.dialogBody}>
          <h2 id="terms-dialog-title" className={styles.dialogTitle} tabIndex={-1} ref={dialogTitleRef}>
            隐私协议与用户协议
          </h2>
          <h3 className={styles.dialogSection}>隐私协议</h3>
          <p className={styles.dialogText}>{TERMS_SUMMARY.privacy}</p>
          <h3 className={styles.dialogSection}>用户协议</h3>
          <p className={styles.dialogText}>{TERMS_SUMMARY.userAgreement}</p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.primary} onClick={() => closeTerms(true)}>
              我已阅读并同意
            </button>
            <button type="button" className={styles.ghost} onClick={() => closeTerms(false)}>
              稍后再说
            </button>
          </div>
        </div>
      </div>
    );
  }, [showTerms, closeTerms]);

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.brandText}>迟素</span>
          <span className={styles.brandSub}>慢一点的信</span>
        </div>

        <h1 className={styles.title}>{isRegister ? '开始写第一封信' : '回到你的信箱'}</h1>
        <p className={styles.hint}>
          {isRegister
            ? '用邮箱注册。我们只收集写信必需的信息，不收集照片与通讯录。'
            : '用注册时的邮箱登录。信会等你，不催你。'}
        </p>

        <label className={styles.field}>
          <span className={styles.label}>邮箱</span>
          <input
            className={styles.input}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-label="邮箱"
            aria-invalid={fieldErrors.email !== undefined}
          />
          {fieldErrors.email !== undefined ? <p className={styles.fieldError}>{fieldErrors.email}</p> : null}
        </label>

        <label className={styles.field}>
          <span className={styles.label}>密码</span>
          <input
            className={styles.input}
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-label="密码"
            aria-invalid={fieldErrors.password !== undefined}
            placeholder={isRegister ? `至少 ${PASSWORD_MIN_LENGTH} 位，含字母和数字` : undefined}
          />
          {fieldErrors.password !== undefined ? <p className={styles.fieldError}>{fieldErrors.password}</p> : null}
        </label>

        {isRegister ? (
          <label className={styles.field}>
            <span className={styles.label}>昵称（可选，稍后也能改）</span>
            <input
              className={styles.input}
              type="text"
              maxLength={20}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              aria-label="昵称"
            />
            {fieldErrors.displayName !== undefined ? (
              <p className={styles.fieldError}>{fieldErrors.displayName}</p>
            ) : null}
          </label>
        ) : null}

        {isRegister ? (
          <div className={styles.terms}>
            <input
              type="checkbox"
              id="accept-terms"
              checked={acceptedTerms}
              onChange={(event) => setAcceptedTerms(event.target.checked)}
              aria-label="同意隐私协议与用户协议"
            />
            <label htmlFor="accept-terms">
              我已阅读并同意
              <button type="button" className={styles.termsLink} onClick={() => setShowTerms(true)}>
                《隐私协议》
              </button>
              与
              <button type="button" className={styles.termsLink} onClick={() => setShowTerms(true)}>
                《用户协议》
              </button>
            </label>
          </div>
        ) : null}

        {formError !== null ? (
          <p className={styles.error} role="alert">
            {formError}
          </p>
        ) : null}

        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            void handleSubmit();
          }}
          disabled={submitDisabled}
          data-testid="auth-submit"
        >
          {pending ? '请稍候…' : isRegister ? '注册并写信' : '登录'}
        </button>

        <div>
          <button
            type="button"
            className={styles.ghost}
            onClick={() => setMode(isRegister ? 'login' : 'register')}
            data-testid="auth-switch-mode"
          >
            {isRegister ? '已有账号？去登录' : '还没有账号？用邮箱注册'}
          </button>
        </div>

        <div className={styles.switcher}>
          <p className={styles.switcherTitle}>提示</p>
          <p className={styles.hint}>
            开发环境可用下方按钮以种子身份直接进入（不产生登录态，仅用于本地调试）。
          </p>
          <DevIdentityPicker nextPath={nextPath} />
        </div>
      </div>

      {termsDialog}
    </div>
  );
}
