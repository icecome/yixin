import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { NavLink } from 'react-router-dom';
import { AccountMenu } from '../../features/auth/AccountMenu';
import styles from './AppShell.module.css';
/**
 * 渲染页面骨架。
 * @param props 见 {@link AppShellProps}。
 */
export function AppShell({ children }) {
    return (_jsxs("div", { className: styles.shell, children: [_jsxs("header", { className: styles.header, children: [_jsxs(NavLink, { to: "/mailbox", className: styles.brand, children: [_jsx("span", { className: styles.brandMark, "aria-hidden": "true" }), _jsx("span", { className: styles.brandText, children: "\u8FDF\u7D20" }), _jsx("span", { className: styles.brandSub, children: "\u6162\u4E00\u70B9\u7684\u4FE1" })] }), _jsxs("nav", { className: styles.nav, "aria-label": "\u4E3B\u5BFC\u822A", children: [_jsx(NavLink, { to: "/mailbox", className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u4FE1\u7BB1" }), _jsx(NavLink, { to: "/compose", className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u5199\u4FE1" }), _jsx(NavLink, { to: "/profile", className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u8EAB\u4EFD" })] }), _jsx("div", { className: styles.right, children: _jsx(AccountMenu, {}) })] }), _jsx("main", { className: styles.main, children: children }), _jsx("footer", { className: styles.footer, children: _jsx("span", { children: "\u8FDF\u7D20 \u00B7 \u8BA9\u65F6\u95F4\u53C2\u4E0E\u8868\u8FBE" }) })] }));
}
