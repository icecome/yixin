/**
 * LegacyLetterDetailPage 单测：拆阅幂等入口 / 回信入口 / 对话串空态引导。
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LetterDetail } from '@chisu/shared-types';

import { LegacyLetterDetailPage } from '../LegacyLetterDetailPage';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithProviders } from '../../../test-utils/render-with-providers';

function makeDelivered(overrides: Partial<LetterDetail> = {}): LetterDetail {
  const now = new Date().toISOString();
  return {
    id: 'l_delivered',
    status: 'DELIVERED',
    subject: '关于十一月的风',
    contentMd: '阿黎：\\n\\n上海的风已经凉了。',
    envelopeType: 'LINEN',
    version: 3,
    sender: { id: 'u_alice', displayName: '阿黎', city: '上海' },
    recipient: { id: 'u_bob', displayName: '小博', city: '成都' },
    replyToId: null,
    rootLetterId: null,
    quote: null,
    etaAt: now,
    etaBreakdown: null,
    recallDeadlineAt: null,
    sealedAt: now,
    sentAt: now,
    inTransitAt: now,
    deliveredAt: now,
    openedAt: null,
    repliedAt: null,
    recalledAt: null,
    permissions: {
      canEdit: false,
      canSeal: false,
      canSend: false,
      canRecall: false,
      canOpen: true,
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

describe('LegacyLetterDetailPage', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.getState().setUserId('u_bob');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('未拆阅的来信展示"拆阅"入口而不是正文', async () => {
    const letter = makeDelivered();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/thread')) return jsonResponse({ threadId: letter.id, items: [], myRole: 'recipient' });
      if (url.includes('/events')) return jsonResponse({ items: [], nextCursor: null });
      return jsonResponse(letter);
    });

    renderWithProviders([{ path: '/letters/:id', element: <LegacyLetterDetailPage /> }], '/letters/l_delivered');

    expect(await screen.findByTestId('open-button')).toBeTruthy();
    expect(screen.queryByTestId('letter-body')).toBeNull();
  });

  it('对话串只有一封时给出空态引导', async () => {
    const letter = makeDelivered();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/thread')) return jsonResponse({ threadId: letter.id, items: [], myRole: 'recipient' });
      if (url.includes('/events')) return jsonResponse({ items: [], nextCursor: null });
      return jsonResponse(letter);
    });

    renderWithProviders([{ path: '/letters/:id', element: <LegacyLetterDetailPage /> }], '/letters/l_delivered');

    expect(await screen.findByText('这一串信还只有一封')).toBeTruthy();
    expect(screen.getAllByTestId('empty-state').length).toBeGreaterThanOrEqual(1);
  });

  it('拆阅两次只调用一次 open（幂等入口：首次返回后按钮消失）', async () => {
    let opened = false;
    let openCalls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/open') && method === 'POST') {
        openCalls += 1;
        opened = true;
        return jsonResponse({
          letter: makeDelivered({
            status: 'OPENED',
            openedAt: new Date().toISOString(),
            permissions: {
              ...makeDelivered().permissions,
              canOpen: false,
              canReply: true,
              canViewReceipt: false,
            },
          }),
          receipt: {
            letterId: 'l_delivered',
            readerId: 'u_bob',
            openedAt: new Date().toISOString(),
            isFirstOpen: true,
          },
        });
      }
      if (url.includes('/thread')) return jsonResponse({ threadId: 'l_delivered', items: [], myRole: 'recipient' });
      if (url.includes('/events')) return jsonResponse({ items: [], nextCursor: null });
      return jsonResponse(
        opened
          ? makeDelivered({
              status: 'OPENED',
              openedAt: new Date().toISOString(),
              permissions: { ...makeDelivered().permissions, canOpen: false, canReply: true },
            })
          : makeDelivered(),
      );
    });

    renderWithProviders([{ path: '/letters/:id', element: <LegacyLetterDetailPage /> }], '/letters/l_delivered');
    const openButton = await screen.findByTestId('open-button');
    fireEvent.click(openButton);

    await waitFor(() => expect(openCalls).toBe(1));
    await waitFor(() => expect(screen.queryByTestId('open-button')).toBeNull());
    expect(await screen.findByTestId('reply-button')).toBeTruthy();
  });
});
