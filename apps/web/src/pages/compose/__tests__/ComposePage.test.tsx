/**
 * ComposePage 单测：刷新后草稿 100% 还原 + 2s 自动保存落库。
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LetterDetail } from '@chisu/shared-types';

import { LegacyComposePage } from '../LegacyComposePage';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithProviders } from '../../../test-utils/render-with-providers';

const DRAFT_CONTENT = '这是我上次写到一半的信。\n\n后来去泡了杯茶。';

function makeDraft(overrides: Partial<LetterDetail> = {}): LetterDetail {
  const now = new Date().toISOString();
  return {
    id: 'l_draft_1',
    status: 'DRAFT',
    subject: '未完的信',
    contentMd: DRAFT_CONTENT,
    envelopeType: 'KRAFT',
    version: 4,
    sender: { id: 'u_alice', displayName: '阿黎', city: '上海' },
    recipient: { id: 'u_bob', displayName: '小博', city: '成都' },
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

describe('LegacyComposePage', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.getState().setUserId('u_alice');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('进入 /letters/:id/edit 时从服务端加载草稿并原样回填（刷新还原）', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/v1/letters/l_draft_1')) return jsonResponse(makeDraft());
      return jsonResponse({ error: { code: 'NOT_FOUND', message: '未命中', requestId: '', details: {} } }, 404);
    });

    renderWithProviders([{ path: '/letters/:id/edit', element: <LegacyComposePage /> }], '/letters/l_draft_1/edit');

    const body = (await screen.findByLabelText('信件正文')) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(body.value).toBe(DRAFT_CONTENT);
    });
    const subject = screen.getByLabelText('信件标题') as HTMLInputElement;
    expect(subject.value).toBe('未完的信');
    // 字数统计同步
    expect(screen.getByText(`${Array.from(DRAFT_CONTENT).length} 字`)).toBeTruthy();
  });

  it('输入停止 2 秒后发出 PATCH（自动保存）', { timeout: 20000 }, async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { contentMd: string };
        return jsonResponse(makeDraft({ contentMd: body.contentMd, version: 5 }));
      }
      return jsonResponse(makeDraft());
    });

    renderWithProviders([{ path: '/letters/:id/edit', element: <LegacyComposePage /> }], '/letters/l_draft_1/edit');
    const body = (await screen.findByLabelText('信件正文')) as HTMLTextAreaElement;
    await waitFor(() => expect(body.value).toBe(DRAFT_CONTENT));

    // 直接 fireEvent.change 触发一次受控更新（userEvent 在假定时器下过于依赖微任务调度）。
    const nextContent = `${DRAFT_CONTENT}又补了一句。`;
    fireEvent.change(body, { target: { value: nextContent } });
    expect(body.value).toBe(nextContent);

    const patchCallsNow = (): Array<[RequestInfo | URL, RequestInit?]> =>
      fetchMock.mock.calls.filter(
        (call: unknown[]) => (call[1] as RequestInit | undefined)?.method === 'PATCH',
      ) as Array<[RequestInfo | URL, RequestInit?]>;

    // 立刻不应有 PATCH（防抖还没到点）
    expect(patchCallsNow().length).toBe(0);

    await waitFor(() => expect(patchCallsNow().length).toBe(1), { timeout: 4000 });

    const payload = JSON.parse(String(patchCallsNow()[0][1]?.body)) as {
      expectedVersion: number;
      contentMd: string;
    };
    expect(payload.expectedVersion).toBe(4);
    expect(payload.contentMd).toContain('又补了一句。');
  });
});
