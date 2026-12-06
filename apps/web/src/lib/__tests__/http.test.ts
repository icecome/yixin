/**
 * http.ts 单测：前缀 / x-dev-user 注入 / 错误归一。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { http, isNormalizedApiError, readErrorMessage, request, setUserIdProvider } from '../http';

describe('lib/http', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setUserIdProvider(() => null);
  });

  it('自动加 /api/v1 前缀并注入 x-dev-user', async () => {
    setUserIdProvider(() => 'u_alice');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    await http.get<{ ok: boolean }>('/letters/l1');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/letters/l1');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-dev-user']).toBe('u_alice');
  });

  it('未选择用户时不注入 x-dev-user 头', async () => {
    setUserIdProvider(() => null);
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));

    await request<unknown>('/dev/users');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['x-dev-user']).toBeUndefined();
  });

  it('把后端统一错误体归一为 NormalizedApiError', async () => {
    setUserIdProvider(() => 'u_alice');
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INVALID_STATE_TRANSITION',
            message: '信件当前状态不允许该操作',
            requestId: 'req_9',
            details: { reason: 'DELIVERED', currentStatus: 'DELIVERED' },
          },
        }),
        { status: 409 },
      ),
    );

    await expect(request('/letters/l1/recall', { method: 'POST', body: {} })).rejects.toSatisfy(
      (error: unknown) => {
        expect(isNormalizedApiError(error)).toBe(true);
        expect(isNormalizedApiError(error) ? error.httpStatus : 0).toBe(409);
        expect(isNormalizedApiError(error) ? error.error.code : '').toBe('INVALID_STATE_TRANSITION');
        expect(isNormalizedApiError(error) ? error.error.details.reason : '').toBe('DELIVERED');
        return true;
      },
    );
  });

  it('网络异常归一为可读文案', async () => {
    setUserIdProvider(() => 'u_alice');
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    try {
      await request('/letters/l1');
      throw new Error('应当抛错');
    } catch (error) {
      expect(isNormalizedApiError(error)).toBe(true);
      expect(readErrorMessage(error)).toContain('网络异常');
    }
  });
});
