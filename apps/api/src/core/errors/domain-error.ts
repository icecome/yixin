/**
 * 领域错误：所有业务失败统一抛出它，由 DomainExceptionFilter 转为错误响应体。
 */
import { ERROR_MESSAGES, ErrorCode, type ApiErrorDetails } from '@chisu/shared-types';

const DEFAULT_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  RECALL_WINDOW_EXPIRED: 409,
  INVALID_STATE_TRANSITION: 409,
  SELF_LETTER_FORBIDDEN: 400,
  RECIPIENT_NOT_FOUND: 404,
  CONTENT_EMPTY: 400,
  LETTER_NOT_DELIVERED: 404,
  IDEMPOTENCY_CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  TERMS_NOT_ACCEPTED: 400,
  EMAIL_ALREADY_REGISTERED: 409,
  INVALID_CREDENTIALS: 401,
  TOKEN_INVALID: 401,
  TOKEN_EXPIRED: 401,
  ACCOUNT_DISABLED: 403,
  AVATAR_NOT_ALLOWED: 400,
  INTERESTS_INVALID: 400,
  TIMEZONE_INVALID: 400,
  PROFILE_INCOMPLETE: 403,
  // PANEL_ITEM_LIMIT 用 500 而非 400：它不是入参错误，是服务端资源上限。
  // ICON_FETCH_FAILED 用 502：失败原因在第三方站点，不在本服务。
  PANEL_ITEM_LIMIT: 500,
  PANEL_URL_INVALID: 400,
  PANEL_BUILTIN_IMMUTABLE: 400,
  ICON_UPLOAD_FAILED: 400,
  ICON_FETCH_FAILED: 502,
};

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details: ApiErrorDetails;

  constructor(
    code: ErrorCode,
    options: { message?: string; httpStatus?: number; details?: ApiErrorDetails } = {},
  ) {
    const message = options.message ?? ERROR_MESSAGES[code];
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.httpStatus = options.httpStatus ?? DEFAULT_HTTP_STATUS[code] ?? 500;
    this.details = options.details ?? {};
    Object.setPrototypeOf(this, DomainError.prototype);
  }

  /** 便捷构造：非法状态跳转（带 reason/currentStatus）。 */
  static invalidTransition(
    message: string,
    reason: 'OPENED' | 'DELIVERED' | 'STATE' | 'NOT_SEALED',
    currentStatus?: string,
  ): DomainError {
    return new DomainError('INVALID_STATE_TRANSITION', {
      message,
      details: { reason, currentStatus },
    });
  }
}
