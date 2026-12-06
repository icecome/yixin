import { ERROR_MESSAGES } from '@chisu/shared-types';
/** API 基础路径（Vite dev server 通过 proxy 转发到 3001）。 */
export const API_BASE = '/api/v1';
let userIdProvider = () => null;
let tokenProvider = () => null;
let refreshHandler = null;
let sessionExpiredHandler = null;
/**
 * 注册当前用户读取器（开发态兜底）。
 */
export function setUserIdProvider(provider) {
    userIdProvider = provider;
}
/** 注册 access token 读取器。 */
export function setTokenProvider(provider) {
    tokenProvider = provider;
}
/** 注册 refresh 处理器（由 session 模块注入，避免 lib → feature 反向依赖）。 */
export function setRefreshHandler(handler) {
    refreshHandler = handler;
}
/** 注册会话失效回调。 */
export function setSessionExpiredHandler(handler) {
    sessionExpiredHandler = handler;
}
function isApiErrorBody(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const candidate = value;
    if (typeof candidate.error !== 'object' || candidate.error === null)
        return false;
    const inner = candidate.error;
    return typeof inner.code === 'string' && typeof inner.message === 'string';
}
function fallbackMessage(code) {
    return ERROR_MESSAGES[code] ?? '请求失败';
}
/** 构造一个前端本地产生的错误（非 HTTP 响应）。 */
export function makeLocalApiError(code, message, details = {}, httpStatus = 0) {
    return {
        httpStatus,
        isNetworkError: httpStatus === 0,
        error: {
            code,
            message: message.length > 0 ? message : fallbackMessage(code),
            requestId: '',
            details,
        },
    };
}
function buildHeaders(options) {
    const { body, headers = {} } = options;
    const requestHeaders = { Accept: 'application/json', ...headers };
    if (body !== undefined) {
        requestHeaders['Content-Type'] = 'application/json';
    }
    const token = tokenProvider();
    if (token !== null && token.length > 0) {
        requestHeaders.Authorization = `Bearer ${token}`;
        return requestHeaders;
    }
    // 无 token：开发态兜底（生产无 token 时后端直接 401）
    const userId = options.userId !== undefined ? options.userId : userIdProvider();
    if (userId !== null && userId.length > 0) {
        requestHeaders['x-dev-user'] = userId;
    }
    return requestHeaders;
}
/**
 * 发送请求并解析 JSON。
 *
 * @throws {NormalizedApiError} 任何非 2xx 或网络异常。
 */
export async function request(path, options = {}) {
    return execute(path, options, false);
}
async function execute(path, options, isRetryAfterRefresh) {
    const { method = 'GET', body, signal } = options;
    const requestHeaders = buildHeaders(options);
    let response;
    try {
        response = await fetch(`${API_BASE}${path}`, {
            method,
            headers: requestHeaders,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal,
        });
    }
    catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
        }
        throw makeLocalApiError('INTERNAL_ERROR', '网络异常，请检查后端服务是否启动');
    }
    const requestId = response.headers.get('x-request-id') ?? '';
    const text = await response.text();
    const payload = text.length > 0 ? safeParseJson(text) : null;
    if (!response.ok) {
        const normalized = isApiErrorBody(payload)
            ? {
                httpStatus: response.status,
                isNetworkError: false,
                error: {
                    code: payload.error.code,
                    message: payload.error.message,
                    requestId: payload.error.requestId ?? requestId,
                    details: payload.error.details ?? {},
                },
            }
            : makeLocalApiError(response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR', `请求失败（HTTP ${response.status}）`, {}, response.status);
        // 401 → 尝试静默刷新并重放一次
        const canRefresh = !isRetryAfterRefresh &&
            options.skipAuthRefresh !== true &&
            response.status === 401 &&
            refreshHandler !== null &&
            (normalized.error.code === 'TOKEN_EXPIRED' ||
                normalized.error.code === 'TOKEN_INVALID' ||
                normalized.error.code === 'UNAUTHORIZED');
        if (canRefresh && refreshHandler !== null) {
            const handler = refreshHandler;
            const nextTokens = await handler().catch(() => null);
            if (nextTokens !== null) {
                return execute(path, options, true);
            }
            sessionExpiredHandler?.();
            throw makeLocalApiError('UNAUTHORIZED', '登录已过期，请重新登录', {}, 401);
        }
        if (response.status === 401) {
            sessionExpiredHandler?.();
        }
        throw normalized;
    }
    return payload;
}
function safeParseJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return null;
    }
}
/** 便捷方法集合。 */
export const http = {
    get: (path, options = {}) => request(path, { ...options, method: 'GET' }),
    post: (path, body, options = {}) => request(path, { ...options, method: 'POST', body }),
    patch: (path, body, options = {}) => request(path, { ...options, method: 'PATCH', body }),
    delete: (path, options = {}) => request(path, { ...options, method: 'DELETE' }),
};
/** 类型守卫：判断是否为归一错误。 */
export function isNormalizedApiError(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const candidate = value;
    return typeof candidate.error === 'object' && candidate.error !== null;
}
/** 从任意异常中提取用户可读文案。 */
export function readErrorMessage(error) {
    if (isNormalizedApiError(error))
        return error.error.message;
    if (error instanceof Error)
        return error.message;
    return '未知错误';
}
/** 从任意异常中提取业务错误码。 */
export function readErrorCode(error) {
    if (isNormalizedApiError(error))
        return error.error.code;
    return null;
}
/** 提取 `details.fields`（表单逐字段错误）。 */
export function readFieldErrors(error) {
    if (!isNormalizedApiError(error))
        return {};
    const fields = error.error.details?.fields;
    if (!Array.isArray(fields))
        return {};
    const result = {};
    for (const item of fields) {
        if (typeof item === 'object' && item !== null && 'field' in item && 'message' in item) {
            const field = item.field;
            const message = item.message;
            if (typeof field === 'string' && typeof message === 'string') {
                result[field] = message;
            }
        }
    }
    return result;
}
