/**
 * useAutosave 单测：2s 防抖 / 离线暂存 / 409 冲突 / 成功保存。
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LetterDetail } from '@chisu/shared-types';

import { useAutosave } from '../useAutosave';

/** 构造一个最小的 LetterDetail 测试夹具。 */
function makeLetter(overrides: Partial<LetterDetail> = {}): LetterDetail {
  const now = new Date().toISOString();
  return {
    id: 'l_test',
    status: 'DRAFT',
    subject: '题目',
    contentMd: '正文',
    envelopeType: 'LINEN',
    version: 1,
    sender: { id: 'u_alice', displayName: '阿黎' },
    recipient: { id: 'u_bob', displayName: '小博' },
    replyToId: null,
    rootLetterId: null,
    quote: null,
    etaAt: null,
    etaBreakdown: null,
    recallDeadlineAt: null,
    sealedAt: null,
    sentAt: null,
    inTransitAt: null,
    deliveredAt: null,
    openedAt: null,
    repliedAt: null,
    recalledAt: null,
    permissions: {
      canEdit: true,
      canSeal: true,
      canSend: false,
      canRecall: false,
      canOpen: false,
      canReply: false,
      canViewReceipt: false,
      recallCountdownSeconds: 0,
      recallUnavailableReason: null,
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('useAutosave', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('输入后 2 秒才发一次 PATCH（防抖合并连续输入）', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(makeLetter({ version: 2 })), {
        status: 200,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req_1' },
      }),
    );

    const onSaved = vi.fn();
    const { result } = renderHook(() =>
      useAutosave({ letterId: 'l_test', version: 1, onSaved }),
    );

    act(() => {
      result.current.scheduleSave({ subject: '题', contentMd: '一', envelopeType: 'LINEN' });
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      result.current.scheduleSave({ subject: '题', contentMd: '一二', envelopeType: 'LINEN' });
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    // 第 1 秒时不该发请求（被第二次输入重置），第 2 秒末仍未到点
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.status).toBe('TYPING');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/letters/l_test');
    expect(init.method).toBe('PATCH');
    const body = JSON.parse(String(init.body)) as { expectedVersion: number; contentMd: string };
    expect(body.expectedVersion).toBe(1);
    expect(body.contentMd).toBe('一二');
    expect(result.current.status).toBe('SAVED');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('离线时进入"已暂存于本地"，恢复在线后自动补发', async () => {
    const onSaved = vi.fn();
    const { result } = renderHook(() =>
      useAutosave({ letterId: 'l_test', version: 1, onSaved }),
    );

    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    act(() => {
      result.current.scheduleSave({ subject: null, contentMd: '离线写的', envelopeType: 'KRAFT' });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.status).toBe('SAVED_LOCAL');
    expect(result.current.isDirty).toBe(true);

    onlineSpy.mockReturnValue(true);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(makeLetter({ version: 2 })), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.status).toBe('SAVED');
    onlineSpy.mockRestore();
  });

  it('409 VERSION_CONFLICT 时进入冲突态并回调最新内容', async () => {
    const latest = makeLetter({ version: 7, contentMd: '别处写的' });
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'VERSION_CONFLICT',
            message: '草稿已被其他窗口修改',
            requestId: 'req_2',
            details: { latest },
          },
        }),
        { status: 409, headers: { 'content-type': 'application/json' } },
      ),
    );

    const onConflict = vi.fn();
    const { result } = renderHook(() =>
      useAutosave({ letterId: 'l_test', version: 3, onSaved: vi.fn(), onConflict }),
    );

    act(() => {
      result.current.scheduleSave({ subject: null, contentMd: '本窗口写的', envelopeType: null });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.status).toBe('CONFLICT');
    expect(onConflict).toHaveBeenCalledWith(latest);
  });

  it('flush 会立即保存（不等 2 秒），无改动时直接返回 true', async () => {
    const { result } = renderHook(() =>
      useAutosave({ letterId: 'l_test', version: 1, onSaved: vi.fn() }),
    );

    await act(async () => {
      const clean = await result.current.flush();
      expect(clean).toBe(true);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(makeLetter({ version: 2 })), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    act(() => {
      result.current.scheduleSave({ subject: 't', contentMd: 'c', envelopeType: 'LINEN' });
    });
    let flushed = false;
    await act(async () => {
      flushed = await result.current.flush();
    });
    expect(flushed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
