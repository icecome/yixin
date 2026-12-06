import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * DevIdentityPicker（仅开发环境）：显式点选种子身份进入信箱。
 *
 * 为什么需要显式点选：F-01 落地真实登录后，未登录必须被 `RequireAuth` 重定向到 `/login`。
 * 若仍保留"打开即自动登录"的旧行为，会把鉴权行为掩盖掉（验收项"未登录 302 回跳"无法验证）。
 * 因此开发态替身降级为登录页上的一个显式入口。
 */
import { useNavigate } from 'react-router-dom';
import { useDevUsers } from '../session/use-session';
import { useSessionStore } from '../session/session-store';
import styles from './DevIdentityPicker.module.css';
/**
 * 开发态身份点选器。
 * @param props 见 {@link DevIdentityPickerProps}。
 */
export function DevIdentityPicker({ nextPath }) {
    const navigate = useNavigate();
    const setUserId = useSessionStore((state) => state.setUserId);
    const usersQuery = useDevUsers();
    if (!import.meta.env.DEV)
        return null;
    const items = (usersQuery.data?.items ?? []).filter((item) => !item.isSystem);
    if (items.length === 0)
        return null;
    return (_jsxs("div", { className: styles.wrap, "data-testid": "dev-identity-picker", children: [_jsx("p", { className: styles.title, children: "\u5F00\u53D1\u6001\u8EAB\u4EFD\uFF08\u4EC5\u672C\u5730\u8C03\u8BD5\u53EF\u89C1\uFF0C\u4E0D\u4EA7\u751F\u767B\u5F55\u6001\uFF09" }), _jsx("div", { className: styles.row, children: items.map((item) => (_jsxs("button", { type: "button", className: styles.chip, onClick: () => {
                        setUserId(item.id);
                        navigate(nextPath, { replace: true });
                    }, "data-testid": `dev-identity-${item.id}`, children: [item.displayName, item.city !== null ? ` · ${item.city}` : ''] }, item.id))) })] }));
}
