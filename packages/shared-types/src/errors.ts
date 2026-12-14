/**
 * 统一错误码（本轮全集）与错误响应体。
 */

export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  RECALL_WINDOW_EXPIRED: 'RECALL_WINDOW_EXPIRED',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  SELF_LETTER_FORBIDDEN: 'SELF_LETTER_FORBIDDEN',
  RECIPIENT_NOT_FOUND: 'RECIPIENT_NOT_FOUND',
  CONTENT_EMPTY: 'CONTENT_EMPTY',
  LETTER_NOT_DELIVERED: 'LETTER_NOT_DELIVERED',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  // ── F-01 账号 ──
  TERMS_NOT_ACCEPTED: 'TERMS_NOT_ACCEPTED',
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_INVALID: 'TOKEN_INVALID',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  // ── F-02 身份配置 ──
  AVATAR_NOT_ALLOWED: 'AVATAR_NOT_ALLOWED',
  INTERESTS_INVALID: 'INTERESTS_INVALID',
  TIMEZONE_INVALID: 'TIMEZONE_INVALID',
  PROFILE_INCOMPLETE: 'PROFILE_INCOMPLETE',
  // ── F-03 桌面面板 ──
  PANEL_ITEM_LIMIT: 'PANEL_ITEM_LIMIT',
  PANEL_URL_INVALID: 'PANEL_URL_INVALID',
  PANEL_BUILTIN_IMMUTABLE: 'PANEL_BUILTIN_IMMUTABLE',
  ICON_UPLOAD_FAILED: 'ICON_UPLOAD_FAILED',
  ICON_FETCH_FAILED: 'ICON_FETCH_FAILED',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: '参数校验失败',
  UNAUTHORIZED: '未登录或会话已失效',
  FORBIDDEN: '无权操作该信件',
  NOT_FOUND: '信件不存在',
  VERSION_CONFLICT: '草稿已被其他窗口修改',
  RECALL_WINDOW_EXPIRED: '已超过 30 分钟，信件已在途中',
  INVALID_STATE_TRANSITION: '信件当前状态不允许该操作',
  SELF_LETTER_FORBIDDEN: '不能给自己写信',
  RECIPIENT_NOT_FOUND: '收信人不存在',
  CONTENT_EMPTY: '信件内容不能为空',
  LETTER_NOT_DELIVERED: '信件尚未送达，无法拆阅',
  IDEMPOTENCY_CONFLICT: '幂等键已用于不同请求',
  RATE_LIMITED: '请求过于频繁',
  INTERNAL_ERROR: '服务端错误，请稍后重试',
  TERMS_NOT_ACCEPTED: '请先阅读并同意隐私协议与用户协议',
  EMAIL_ALREADY_REGISTERED: '该邮箱已注册，请直接登录',
  INVALID_CREDENTIALS: '邮箱或密码不正确',
  TOKEN_INVALID: '登录状态无效，请重新登录',
  TOKEN_EXPIRED: '登录已过期，请重新登录',
  ACCOUNT_DISABLED: '账号已停用',
  AVATAR_NOT_ALLOWED: '请选择插画头像（不支持真实照片）',
  INTERESTS_INVALID: '兴趣标签不合法',
  TIMEZONE_INVALID: '请选择有效的时区',
  PROFILE_INCOMPLETE: '请先完成身份配置',
  PANEL_ITEM_LIMIT: '桌面项已达上限，请先删除不用的项',
  PANEL_URL_INVALID: '链接格式不正确，只支持 http 与 https 开头的网址',
  PANEL_BUILTIN_IMMUTABLE: '内置应用不支持此操作',
  ICON_UPLOAD_FAILED: '图标上传失败，请换一张图片',
  ICON_FETCH_FAILED: '图标获取失败，可以手动上传',
};

/** `INVALID_STATE_TRANSITION` 的细分原因（前端优先读 `details.reason`）。 */
export const InvalidTransitionReason = {
  OPENED: 'OPENED',
  DELIVERED: 'DELIVERED',
  STATE: 'STATE',
  NOT_SEALED: 'NOT_SEALED',
} as const;
export type InvalidTransitionReason =
  (typeof InvalidTransitionReason)[keyof typeof InvalidTransitionReason];

export interface ValidationFieldError {
  field: string;
  message: string;
}

export interface ApiErrorDetails {
  reason?: InvalidTransitionReason | string;
  currentStatus?: string;
  fields?: ValidationFieldError[];
  latest?: unknown;
  [key: string]: unknown;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    details: ApiErrorDetails;
  };
}

/** 前端归一后的错误对象（http.ts 产出）。 */
export interface ApiError extends ApiErrorBody {
  error: ApiErrorBody['error'];
  httpStatus: number;
}
