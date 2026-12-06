/**
 * AccountMenu：顶栏账号区（F-01）。
 *
 * 已登录：显示插画头像 + 昵称，点击展开「身份配置 / 退出登录」。
 * 未登录（生产）：显示「登录 / 注册」入口。
 * 开发态：同时渲染 `UserSwitcher`（身份替身切换），互不干扰。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { IllustrationAvatar } from '../../components/IllustrationAvatar/IllustrationAvatar';
import { useLogout } from '../auth/api';
import { useCurrentUser, useIsAuthenticated } from '../session/use-session';
import { UserSwitcher } from '../session/UserSwitcher';
import styles from './AccountMenu.module.css';

/**
 * 账号菜单。
 */
export function AccountMenu() {
  const user = useCurrentUser();
  const authenticated = useIsAuthenticated();
  const logoutMutation = useLogout();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // 点击外部关闭
  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const handleLogout = useCallback(async () => {
    await logoutMutation.mutateAsync({});
    setOpen(false);
    navigate('/login', { replace: true });
  }, [logoutMutation, navigate]);

  if (!authenticated) {
    return (
      <div className={styles.wrap}>
        <UserSwitcher />
        <Link to="/login" className={styles.loginLink} data-testid="account-login-link">
          登录
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.wrap} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        data-testid="account-trigger"
      >
        <IllustrationAvatar avatarKey={user?.avatarKey ?? null} size={28} />
        <span className={styles.name}>{user?.displayName ?? '我的账号'}</span>
      </button>
      {open ? (
        <div className={styles.menu} role="menu">
          <Link className={styles.menuItem} to="/profile" role="menuitem" onClick={() => setOpen(false)}>
            身份配置
          </Link>
          <button
            type="button"
            className={styles.menuItem}
            role="menuitem"
            onClick={() => {
              void handleLogout();
            }}
            data-testid="account-logout"
          >
            退出登录
          </button>
        </div>
      ) : null}
    </div>
  );
}
