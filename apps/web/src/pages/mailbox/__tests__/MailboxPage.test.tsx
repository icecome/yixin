/**
 * MailboxPage 单测：三个 tab（收件/寄出/草稿）、空态引导、列表渲染。
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LetterSummary } from '@chisu/shared-types';

import { MailboxPage } from '../MailboxPage';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithProviders } from '../../../test-utils/render-with-providers';

function makeSummary(overrides: Partial<LetterSummary> = {}): LetterSummary {
  const now = new Date().toISOString();
  return {
    id: 'l_1',
    box: 'inbox',
    status: 'DELIVERED',
    subject: '关于十一月的风',
    preview: '上海的风已经凉了。',
    sender: { id: 'u_alice', displayName: '阿黎' },
    recipient: { id: 'u_bob', displayName: '小博' },
    etaAt: now,
    deliveredAt: now,
    openedAt: null,
    sentAt: now,
    recallDeadlineAt: null,
    rootLetterId: null,
    hasUnreadReply: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('MailboxPage', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.getState().setUserId('u_bob');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('默认落在收件 tab，并渲染收件列表', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ items: [makeSummary()], nextCursor: null }));

    renderWithProviders([{ path: '/mailbox', element: <MailboxPage /> }], '/mailbox');

    const inboxTab = await screen.findByTestId('tab-inbox');
    expect(inboxTab.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByTestId('letter-card')).toBeTruthy();
    expect(screen.getByText('关于十一月的风')).toBeTruthy();
    expect(screen.getByText(/来自 阿黎/)).toBeTruthy();
  });

  it('切到草稿 tab 时请求 box=drafts 且空态引导可用', async () => {
    const requested: string[] = [];
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes('box=drafts')) return jsonResponse({ items: [], nextCursor: null });
      return jsonResponse({ items: [makeSummary()], nextCursor: null });
    });

    renderWithProviders([{ path: '/mailbox', element: <MailboxPage /> }], '/mailbox');
    await screen.findByTestId('letter-card');

    fireEvent.click(screen.getByTestId('tab-drafts'));

    await waitFor(() => {
      expect(requested.some((url) => url.includes('box=drafts'))).toBe(true);
    });
    expect(await screen.findByText('没有未完成的草稿')).toBeTruthy();
    expect(screen.getByText('写一封信')).toBeTruthy();
  });

  it('寄出 tab 的条目以"寄给 X"视角展示', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('box=sent')) {
        return jsonResponse({ items: [makeSummary({ box: 'sent', status: 'SENT' })], nextCursor: null });
      }
      return jsonResponse({ items: [], nextCursor: null });
    });

    renderWithProviders([{ path: '/mailbox', element: <MailboxPage /> }], '/mailbox?box=sent');

    expect(await screen.findByText(/寄给 小博/)).toBeTruthy();
  });
});
