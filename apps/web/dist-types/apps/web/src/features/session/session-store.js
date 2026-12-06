/**
 * 会话 store（F-01 真实登录 + 保留开发态身份兜底）。
 *
 * 职责：
 * - 持有 access / refresh token 与当前用户资料（`localStorage` 持久化，刷新后免登录）；
 * - 向 `lib/http` 注册两个提供者：`tokenProvider`（注入 Authorization）与
 *   `userIdProvider`（开发态 `x-dev-user` 兜底，供既有 e2e/手工脚本使用）；
 * - 提供 `setSession / clearSession` 供登录页、账号菜单、401 刷新失败时调用。
 *
 * 安全取舍：MVP 把 token 放 localStorage（Web 端跨域 HttpOnly Cookie 的简化替代）。
 * 生产建议改为 HttpOnly + SameSite=Strict Cookie + CSRF token，保留同一 store 接口即可切换。
 */
import { create } from 'zustand';
import { setTokenProvider, setUserIdProvider } from '../../lib/http';
/** localStorage 键名。 */
export const DEV_USER_STORAGE_KEY = 'chisu.devUser';
export const SESSION_STORAGE_KEY = 'chisu.session';
function readPersistedSession() {
    if (typeof window === 'undefined')
        return null;
    try {
        const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
        if (raw === null || raw.length === 0)
            return null;
        const parsed = JSON.parse(raw);
        if (typeof parsed.userId !== 'string' ||
            parsed.tokens === undefined ||
            parsed.tokens === null ||
            typeof parsed.tokens.accessToken !== 'string' ||
            parsed.user === undefined ||
            parsed.user === null) {
            return null;
        }
        return parsed;
    }
    catch {
        return null;
    }
}
function readPersistedDevUserId() {
    if (typeof window === 'undefined')
        return null;
    try {
        const raw = window.localStorage.getItem(DEV_USER_STORAGE_KEY);
        return raw !== null && raw.length > 0 ? raw : null;
    }
    catch {
        return null;
    }
}
function persistSession(session) {
    if (typeof window === 'undefined')
        return;
    try {
        if (session === null) {
            window.localStorage.removeItem(SESSION_STORAGE_KEY);
        }
        else {
            window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
        }
    }
    catch {
        // 隐私模式：仅内存会话有效
    }
}
function persistDevUserId(userId) {
    if (typeof window === 'undefined')
        return;
    try {
        if (userId === null) {
            window.localStorage.removeItem(DEV_USER_STORAGE_KEY);
        }
        else {
            window.localStorage.setItem(DEV_USER_STORAGE_KEY, userId);
        }
    }
    catch {
        // ignore
    }
}
const initial = readPersistedSession();
/** 会话 store（zustand v4）。 */
export const useSessionStore = create((set, get) => ({
    userId: initial?.userId ?? readPersistedDevUserId(),
    tokens: initial?.tokens ?? null,
    user: initial?.user ?? null,
    setSession: (payload) => {
        persistSession(payload);
        persistDevUserId(payload.userId);
        set({ userId: payload.userId, tokens: payload.tokens, user: payload.user });
    },
    setUser: (user) => {
        const state = get();
        if (state.tokens === null) {
            set({ user, userId: user.id });
            return;
        }
        persistSession({ userId: user.id, tokens: state.tokens, user });
        set({ user, userId: user.id });
    },
    setTokens: (tokens) => {
        const state = get();
        if (state.user === null) {
            set({ tokens });
            return;
        }
        persistSession({ userId: state.user.id, tokens, user: state.user });
        set({ tokens });
    },
    setUserId: (userId) => {
        persistDevUserId(userId);
        set({ userId });
    },
    clearSession: () => {
        persistSession(null);
        persistDevUserId(null);
        set({ userId: null, tokens: null, user: null });
    },
    clear: () => {
        get().clearSession();
    },
    isAuthenticated: () => {
        const tokens = get().tokens;
        return tokens !== null && tokens.accessToken.length > 0;
    },
}));
// 注册给 http 层（避免 store → api → store 循环依赖）
setUserIdProvider(() => useSessionStore.getState().userId);
setTokenProvider(() => useSessionStore.getState().tokens?.accessToken ?? null);
