/**
 * http.ts 401 静默刷新（F-01）单测。
 *
 * 验收：access token 过期（TOKEN_EXPIRED）→ 用 refresh 换新 token 后**自动重放原请求**，
 * 调用方无感知；刷新失败 → 清会话回调被触发且抛出 401。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  request,
  setRefreshHandler,
  setSessionExpiredHandler,
  setTokenProvider,
  setUserIdProvider,
} from '../http';

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_test' },
  });
}

const expiredBody = {
  error: { code: 'TOKEN_EXPIRED', message: '登录已过期，请重新登录', requestId: 'r1', details: {} },
};

describe('lib/http · 401 刷新重试', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    setUserIdProvider(() => null);
    setTokenProvider(() => 'old-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setRefreshHandler(null);
    setSessionExpiredHandler(null);
    setTokenProvider(() => null);
    setUserIdProvider(() => null);
  });

  it('TOKEN_EXPIRED → 刷新后自动重放，返回重放结果', async () => {
    let call = 0;
    fetchMock.mockImplementation(async () => {
      call += 1;
      if (call === 1) return jsonResponse(expiredBody, 401);
      return jsonResponse({ ok: true, items: [] }, 200);
    });

    const refreshed = vi.fn(async () => {
      setTokenProvider(() => 'new-token');
      return {
        tokenType: 'Bearer' as const,
        accessToken: 'new-token',
        accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
        refreshToken: 'new-refresh',
        refreshTokenExpiresAt: new Date(Date.now() + 2_592_000_000).toISOString(),
      };
    });
    setRefreshHandler(refreshed);

    const result = await request<{ ok: boolean }>('/letters?box=inbox');

    expect(result.ok).toBe(true);
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 第二次请求已带新 token
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((secondInit.headers as Record<string, string>).Authorization).toBe('Bearer new-token');
  });

  it('刷新失败 → 触发会话失效回调并抛 401', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(expiredBody, 401));
    setRefreshHandler(async () => null);
    const expired = vi.fn();
    setSessionExpiredHandler(expired);

    await expect(request('/me')).rejects.toSatisfy((error: unknown) => {
      const candidate = error as { httpStatus?: number; error?: { code?: string } };
      expect(candidate.httpStatus).toBe(401);
      expect(candidate.error?.code).toBe('UNAUTHORIZED');
      return true;
    });
    expect(expired).toHaveBeenCalledTimes(1);
    // 只重试一次：401 → 刷新失败 → 不再重放
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('skipAuthRefresh（刷新接口自身）不会递归刷新', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(expiredBody, 401));
    const refreshed = vi.fn(async () => null);
    setRefreshHandler(refreshed);

    await expect(
      request('/auth/refresh', { method: 'POST', body: { refreshToken: 'x' }, skipAuthRefresh: true }),
    ).rejects.toSatisfy(() => true);
    expect(refreshed).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('有 token 时注入 Authorization，不再注入 x-dev-user', async () => {
    setUserIdProvider(() => 'u_alice');
    setTokenProvider(() => 'jwt-token');
    fetchMock.mockImplementation(async () => jsonResponse({ ok: true }, 200));

    await request('/me');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer jwt-token');
    expect(headers['x-dev-user']).toBeUndefined();
  });
});
