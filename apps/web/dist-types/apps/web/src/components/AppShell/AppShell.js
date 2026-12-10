import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { NavLink } from 'react-router-dom';
import { AccountMenu } from '../../features/auth/AccountMenu';
import { useTheme } from '../../features/theme/use-theme';
import { useIsAuthenticated } from '../../features/session/use-session';
import styles from './AppShell.module.css';
/** 顶栏图标（统一 18px / 1.6 stroke）。 */
function MailIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("rect", { x: "3", y: "5", width: "18", height: "14", rx: "2" }), _jsx("path", { d: "m4 7 8 6 8-6" })] }));
}
/**
 * 渲染页面骨架。
 * @param props 见 {@link AppShellProps}。
 */
export function AppShell({ children, bleed = false, fill = false }) {
    const authenticated = useIsAuthenticated();
    const { theme, toggle } = useTheme();
    return (_jsxs("div", { className: fill ? styles.shellFill : styles.shell, children: [_jsxs("header", { className: styles.header, children: [_jsxs(NavLink, { to: "/", className: styles.brand, "aria-label": "YIXIN \u4FE1\u7B3A \u9996\u9875", children: [_jsx("span", { className: styles.brandMark, "aria-hidden": "true", children: _jsx(MailIcon, {}) }), _jsx("span", { className: styles.brandText, children: "YIXIN" }), _jsx("span", { className: styles.brandSub, children: "\u666E\u901A\u6536\u4FE1\u4E0E\u53D1\u4FE1" })] }), _jsxs("nav", { className: styles.nav, "aria-label": "\u4E3B\u5BFC\u822A", children: [_jsx(NavLink, { to: "/", end: true, className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u9996\u9875" }), _jsx(NavLink, { to: "/compose", className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u5199\u4FE1" }), _jsx(NavLink, { to: "/find", className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u7F16\u53F7\u67E5\u4FE1" }), authenticated ? (_jsx(NavLink, { to: "/inbox", className: ({ isActive }) => (isActive ? `${styles.navLink} ${styles.navActive}` : styles.navLink), children: "\u6211\u7684\u90AE\u7BB1" })) : null] }), _jsxs("div", { className: styles.right, children: [_jsx("button", { type: "button", className: styles.themeButton, onClick: toggle, "aria-label": theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题', children: theme === 'dark' ? '亮色' : '暗色' }), _jsx(AccountMenu, {})] })] }), _jsx("main", { className: [bleed ? styles.mainBleed : styles.main, fill ? styles.mainFill : ""]
                    .filter((name) => name.length > 0)
                    .join(" "), children: children }), bleed || fill ? null : (_jsx("footer", { className: styles.footer, "data-app-footer": true, children: _jsx("span", { children: "YIXIN \u4FE1\u7B3A \u00B7 \u6BCF\u5C01\u4FE1\u90FD\u6709\u552F\u4E00\u7F16\u53F7" }) }))] }));
}
