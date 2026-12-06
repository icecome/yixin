import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 开发态用户切换器（生产环境不渲染）。
 * 属于"身份替身"辅助 UI，不属于 F-01~F-03 功能。
 */
import { useQueryClient } from '@tanstack/react-query';
import { useDevUsers } from './use-session';
import { useSessionStore } from './session-store';
import styles from './UserSwitcher.module.css';
/**
 * 顶部用户切换按钮组。
 * @returns 生产环境下返回 null。
 */
export function UserSwitcher() {
    const queryClient = useQueryClient();
    const userId = useSessionStore((state) => state.userId);
    const setUserId = useSessionStore((state) => state.setUserId);
    const usersQuery = useDevUsers();
    if (import.meta.env.PROD)
        return null;
    const items = (usersQuery.data?.items ?? []).filter((item) => !item.isSystem);
    return (_jsxs("div", { className: styles.switcher, role: "group", "aria-label": "\u5207\u6362\u5F00\u53D1\u6001\u8EAB\u4EFD", children: [_jsx("span", { className: styles.caption, children: "\u8EAB\u4EFD" }), items.map((item) => {
                const active = item.id === userId;
                return (_jsx("button", { type: "button", className: active ? `${styles.chip} ${styles.active}` : styles.chip, "aria-pressed": active, onClick: () => {
                        if (active)
                            return;
                        setUserId(item.id);
                        queryClient.clear();
                    }, children: item.displayName }, item.id));
            })] }));
}
