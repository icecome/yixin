/**
 * HTTP 客户端薄封装（F-01 升级：JWT + refresh 重试）。
 *
 * 职责：
 * 1. 统一加 `/api/v1` 前缀；
 * 2. 注入 `Authorization: Bearer <accessToken>`（有 token 时）；无 token 且开发态时注入
 *    `x-dev-user`（身份替身，保留双端模拟能力）；
 * 3. **401 自动刷新重试一次**：命中 `TOKEN_EXPIRED` / `TOKEN_INVALID` / `UNAUTHORIZED` 时用
 *    refresh token 换新 access token 后重放原请求；刷新失败则清空会话并抛出 401（路由守卫跳登录）；
 * 4. 把后端统一错误体 `{ error: { code, message, requestId, details } }` 归一为 `ApiError`。
 */
import type { ApiError, ApiErrorDetails, AuthTokens, ErrorCode } from '@chisu/shared-types';
import { ERROR_MESSAGES } from '@chisu/shared-types';

/** API 基础路径（Vite dev server 通过 proxy 转发到 3001）。 */
export const API_BASE = '/api/v1';

/** 当前用户 id 的只读提供者（开发态 `x-dev-user` 兜底）。 */
type UserIdProvider = () => string | null;
/** access token 提供者。 */
type TokenProvider = () => string | null;
/** 刷新回调：成功返回新令牌，失败返回 null（调用方负责清会话）。 */
type RefreshHandler = () => Promise<AuthTokens | null>;
/** 会话失效回调（刷新失败时触发，用于跳登录页）。 */
type SessionExpiredHandler = () => void;

let userIdProvider: UserIdProvider = () => null;
let tokenProvider: TokenProvider = () => null;
let refreshHandler: RefreshHandler | null = null;
let sessionExpiredHandler: SessionExpiredHandler | null = null;

/**
 * 注册当前用户读取器（开发态兜底）。
 */
export function setUserIdProvider(provider: UserIdProvider): void {
  userIdProvider = provider;
}

/** 注册 access token 读取器。 */
export function setTokenProvider(provider: TokenProvider): void {
  tokenProvider = provider;
}

/** 注册 refresh 处理器（由 session 模块注入，避免 lib → feature 反向依赖）。 */
export function setRefreshHandler(handler: RefreshHandler | null): void {
  refreshHandler = handler;
}

/** 注册会话失效回调。 */
export function setSessionExpiredHandler(handler: SessionExpiredHandler | null): void {
  sessionExpiredHandler = handler;
}

/** 请求选项。 */
export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** 额外请求头（如 `x-dev-reset`、`Idempotency-Key`）。 */
  headers?: Record<string, string>;
  /** 显式指定用户（测试用；默认取 session 中的用户）。 */
  userId?: string | null;
  /** 外部取消信号。 */
  signal?: AbortSignal;
  /** 跳过 401 自动刷新（刷新接口自身必须跳过，否则会递归）。 */
  skipAuthRefresh?: boolean;
}

/** 归一后的错误对象：`ApiError` + 是否网络层失败。 */
export interface NormalizedApiError extends ApiError {
  isNetworkError: boolean;
}

function isApiErrorBody(value: unknown): value is ApiError {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { error?: unknown };
  if (typeof candidate.error !== 'object' || candidate.error === null) return false;
  const inner = candidate.error as { code?: unknown; message?: unknown };
  return typeof inner.code === 'string' && typeof inner.message === 'string';
}

function fallbackMessage(code: ErrorCode): string {
  return ERROR_MESSAGES[code] ?? '请求失败';
}

/** 构造一个前端本地产生的错误（非 HTTP 响应）。 */
export function makeLocalApiError(
  code: ErrorCode,
  message: string,
  details: ApiErrorDetails = {},
  httpStatus = 0,
): NormalizedApiError {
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

function buildHeaders(options: RequestOptions): Record<string, string> {
  const { body, headers = {} } = options;
  const requestHeaders: Record<string, string> = { Accept: 'application/json', ...headers };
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
export async function request<TResponse>(path: string, options: RequestOptions = {}): Promise<TResponse> {
  return execute<TResponse>(path, options, false);
}

async function execute<TResponse>(
  path: string,
  options: RequestOptions,
  isRetryAfterRefresh: boolean,
): Promise<TResponse> {
  const { method = 'GET', body, signal } = options;
  const requestHeaders = buildHeaders(options);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw makeLocalApiError('INTERNAL_ERROR', '网络异常，请检查后端服务是否启动');
  }

  const requestId = response.headers.get('x-request-id') ?? '';
  const text = await response.text();
  const payload: unknown = text.length > 0 ? safeParseJson(text) : null;

  if (!response.ok) {
    const normalized: NormalizedApiError = isApiErrorBody(payload)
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
      : makeLocalApiError(
          response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
          `请求失败（HTTP ${response.status}）`,
          {},
          response.status,
        );

    // 401 → 尝试静默刷新并重放一次
    const canRefresh =
      !isRetryAfterRefresh &&
      options.skipAuthRefresh !== true &&
      response.status === 401 &&
      refreshHandler !== null &&
      (normalized.error.code === 'TOKEN_EXPIRED' ||
        normalized.error.code === 'TOKEN_INVALID' ||
        normalized.error.code === 'UNAUTHORIZED');

    if (canRefresh && refreshHandler !== null) {
      const handler: RefreshHandler = refreshHandler;
      const nextTokens = await handler().catch(() => null);
      if (nextTokens !== null) {
        return execute<TResponse>(path, options, true);
      }
      sessionExpiredHandler?.();
      throw makeLocalApiError('UNAUTHORIZED', '登录已过期，请重新登录', {}, 401);
    }

    if (response.status === 401) {
      sessionExpiredHandler?.();
    }
    throw normalized;
  }

  return payload as TResponse;
}

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** 便捷方法集合。 */
export const http = {
  get: <T>(path: string, options: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};

/** 类型守卫：判断是否为归一错误。 */
export function isNormalizedApiError(value: unknown): value is NormalizedApiError {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { error?: unknown };
  return typeof candidate.error === 'object' && candidate.error !== null;
}

/** 从任意异常中提取用户可读文案。 */
export function readErrorMessage(error: unknown): string {
  if (isNormalizedApiError(error)) return error.error.message;
  if (error instanceof Error) return error.message;
  return '未知错误';
}

/** 从任意异常中提取业务错误码。 */
export function readErrorCode(error: unknown): string | null {
  if (isNormalizedApiError(error)) return error.error.code;
  return null;
}

/** 提取 `details.fields`（表单逐字段错误）。 */
export function readFieldErrors(error: unknown): Record<string, string> {
  if (!isNormalizedApiError(error)) return {};
  const fields = error.error.details?.fields;
  if (!Array.isArray(fields)) return {};
  const result: Record<string, string> = {};
  for (const item of fields) {
    if (typeof item === 'object' && item !== null && 'field' in item && 'message' in item) {
      const field = (item as { field: unknown }).field;
      const message = (item as { message: unknown }).message;
      if (typeof field === 'string' && typeof message === 'string') {
        result[field] = message;
      }
    }
  }
  return result;
}
