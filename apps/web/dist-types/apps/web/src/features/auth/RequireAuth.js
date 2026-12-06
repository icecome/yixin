import { jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { Navigate, useLocation } from 'react-router-dom';
import { useSessionStore } from '../session/session-store';
/**
 * 包裹需要登录的页面。
 * @param props 见 {@link RequireAuthProps}。
 */
export function RequireAuth({ children }) {
    const location = useLocation();
    const tokens = useSessionStore((state) => state.tokens);
    const userId = useSessionStore((state) => state.userId);
    const isDev = import.meta.env.DEV;
    const authed = tokens !== null && tokens.accessToken.length > 0;
    const devFallback = isDev && userId !== null && userId.length > 0;
    if (!authed && !devFallback) {
        const next = `${location.pathname}${location.search}`;
        return _jsx(Navigate, { to: `/login?next=${encodeURIComponent(next)}`, replace: true });
    }
    return _jsx(_Fragment, { children: children });
}
