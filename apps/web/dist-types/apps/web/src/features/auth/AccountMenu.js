import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
    const rootRef = useRef(null);
    // 点击外部关闭
    useEffect(() => {
        if (!open)
            return;
        const handler = (event) => {
            if (rootRef.current !== null && !rootRef.current.contains(event.target)) {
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
        return (_jsxs("div", { className: styles.wrap, children: [_jsx(UserSwitcher, {}), _jsx(Link, { to: "/login", className: styles.loginLink, "data-testid": "account-login-link", children: "\u767B\u5F55" })] }));
    }
    return (_jsxs("div", { className: styles.wrap, ref: rootRef, children: [_jsxs("button", { type: "button", className: styles.trigger, "aria-haspopup": "menu", "aria-expanded": open, onClick: () => setOpen((prev) => !prev), "data-testid": "account-trigger", children: [_jsx(IllustrationAvatar, { avatarKey: user?.avatarKey ?? null, size: 28 }), _jsx("span", { className: styles.name, children: user?.displayName ?? '我的账号' })] }), open ? (_jsxs("div", { className: styles.menu, role: "menu", children: [_jsx(Link, { className: styles.menuItem, to: "/profile", role: "menuitem", onClick: () => setOpen(false), children: "\u8EAB\u4EFD\u914D\u7F6E" }), _jsx("button", { type: "button", className: styles.menuItem, role: "menuitem", onClick: () => {
                            void handleLogout();
                        }, "data-testid": "account-logout", children: "\u9000\u51FA\u767B\u5F55" })] })) : null] }));
}
