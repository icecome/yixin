/**
 * 全局异常过滤器：统一错误响应体 `{error:{code,message,requestId,details}}`。
 * - DomainError → 领域码
 * - class-validator 错误（BadRequestException + validation 数组）→ VALIDATION_ERROR + details.fields
 * - 其他 → INTERNAL_ERROR（500），日志记录
 */
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ERROR_MESSAGES, type ApiErrorBody, type ErrorCode, type ValidationFieldError } from '@chisu/shared-types';
import { DomainError } from '../errors/domain-error';
import type { AuthenticatedRequest } from '../guards/auth-request';

interface ValidationPayload {
  message?: string | string[];
  error?: string;
  statusCode?: number;
}

function extractValidationFields(payload: ValidationPayload): ValidationFieldError[] {
  const messages = payload.message;
  if (Array.isArray(messages)) {
    return messages.map((m) => {
      const match = /^([a-zA-Z0-9_]+)\s/.exec(m);
      return { field: match ? match[1] : 'unknown', message: m };
    });
  }
  return [];
}

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<AuthenticatedRequest>();
    const requestId = request.requestId ?? 'unknown';

    let httpStatus = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message: string = ERROR_MESSAGES.INTERNAL_ERROR;
    let details: Record<string, unknown> = {};

    if (exception instanceof DomainError) {
      httpStatus = exception.httpStatus;
      code = exception.code;
      message = exception.message;
      details = exception.details as Record<string, unknown>;
    } else if (exception instanceof HttpException) {
      httpStatus = exception.getStatus();
      const payload = exception.getResponse();
      if (typeof payload === 'string') {
        message = payload;
        code = httpStatus === 404 ? 'NOT_FOUND' : httpStatus === 401 ? 'UNAUTHORIZED' : 'VALIDATION_ERROR';
      } else {
        const obj = payload as ValidationPayload;
        const fields = extractValidationFields(obj);
        if (httpStatus === 400) {
          code = 'VALIDATION_ERROR';
          message = ERROR_MESSAGES.VALIDATION_ERROR;
          details = { fields };
        } else if (httpStatus === 404) {
          code = 'NOT_FOUND';
          message = Array.isArray(obj.message) ? obj.message.join('; ') : (obj.message ?? ERROR_MESSAGES.NOT_FOUND);
        } else if (httpStatus === 401) {
          code = 'UNAUTHORIZED';
          message = ERROR_MESSAGES.UNAUTHORIZED;
        } else {
          code = 'VALIDATION_ERROR';
          message = Array.isArray(obj.message) ? obj.message.join('; ') : (obj.message ?? message);
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(`未处理异常 requestId=${requestId}: ${exception.message}`, exception.stack);
      message = ERROR_MESSAGES.INTERNAL_ERROR;
    } else {
      this.logger.error(`未知异常 requestId=${requestId}: ${String(exception)}`);
    }

    const body: ApiErrorBody = { error: { code, message, requestId, details } };
    // 限流：附带 Retry-After（秒），便于客户端/网关按标准退避
    if (code === 'RATE_LIMITED') {
      const retryAfter = details.retryAfterSeconds;
      if (typeof retryAfter === 'number' && retryAfter > 0) {
        response.setHeader('Retry-After', String(Math.ceil(retryAfter)));
      }
    }
    response.status(httpStatus).json(body);
  }
}
