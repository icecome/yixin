/**
 * 请求 ID 拦截器：生成 requestId（或复用入站 `x-request-id`），回写响应头并挂到 req。
 */
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { ulid } from 'ulid';
import type { AuthenticatedRequest } from '../guards/auth-request';

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();
    const inbound = request.headers['x-request-id'];
    const incoming = Array.isArray(inbound) ? inbound[0] : inbound;
    const requestId = typeof incoming === 'string' && incoming.trim().length > 0 ? incoming.trim() : ulid();
    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    return next.handle();
  }
}
