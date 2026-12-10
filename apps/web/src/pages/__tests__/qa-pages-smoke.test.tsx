/**
 * QA 独立用例（严过关）· 前端 4 个页面在 jsdom 中「真实挂载 + 渲染」冒烟。
 *
 * 目的：补足「SPA fallback 只证明返回 HTML」的缺口 —— 用 Testing Library 真正把
 * MailboxPage / ComposePage / LetterDetailPage / SealPage 挂到 React 树上，
 * 断言能看到各自的关键 DOM，从而证明「页面可打开且渲染成功」。
 *
 * 覆盖设计 §10 与 F-07：「空态引导存在」「引用默认折叠」也在其他页面/组件测试里；
 * 本文件聚焦「路由可挂载 + 关键内容渲染」，并特意补上 SealPage（工程师未覆盖）。
 */
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LetterDetail } from '@chisu/shared-types';

import { MailboxPage } from '../mailbox/MailboxPage';
import { LegacyComposePage } from '../compose/LegacyComposePage';
import { LegacyLetterDetailPage } from '../letter-detail/LegacyLetterDetailPage';
import { SealPage } from '../seal/SealPage';
import { useSessionStore } from '../../features/session/session-store';
import { jsonResponse, renderWithProviders, type FetchMock } from '../../test-utils/render-with-providers';

const NOW = '2026-12-04T09:00:00.000Z';

function baseLetter(overrides: Partial<LetterDetail> = {}): LetterDetail {
  return {
    id: 'l_qa_1',
    status: 'DRAFT',
    subject: '关于十一月的风',
    contentMd: '窗外的风卷起梧桐叶。',
    envelopeType: 'LINEN',
    version: 2,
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
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function emptyList(): { items: unknown[]; nextCursor: null } {
  return { items: [], nextCursor: null };
}

let fetchMock: ReturnType<typeof vi.fn>;

function routeFetch(table: (url: string, init?: RequestInit) => Response | undefined): void {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const hit = table(url, init);
    if (hit !== undefined) return hit;
    // 默认兜底：空列表 / 空对象
    if (url.includes('/letters?')) return jsonResponse(emptyList());
    return jsonResponse({});
  });
  vi.stubGlobal('fetch', fetchMock as unknown as FetchMock);
}

beforeEach(() => {
  useSessionStore.setState({ userId: 'u_alice' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('QA · 前端页面真实挂载渲染（jsdom + Testing Library）', () => {
  it('MailboxPage 可渲染：出现收件箱标题/切换 tab', async () => {
    routeFetch((url) => {
      if (url.includes('/letters?')) return jsonResponse(emptyList());
      return undefined;
    });

    renderWithProviders([{ path: '/mailbox', element: <MailboxPage /> }], '/mailbox');
    // 等待首个查询完成并渲染出信箱页骨架（至少渲染出 tab 或标题）
    await waitFor(() => {
      expect(document.body.textContent).toBeTruthy();
    });
    // 收件/寄出/草稿三 tab 之一应存在
    const hasTabText = /收件|寄出|草稿|信箱/.test(document.body.textContent ?? '');
    expect(hasTabText).toBe(true);
  });

  it('LegacyComposePage 可渲染：有可编辑的正文输入区', async () => {
    routeFetch((url) => {
      if (url.match(/\/letters\/[^?]+$/) && !url.includes('/letters?')) {
        return jsonResponse(baseLetter({ id: 'l_qa_edit' }));
      }
      return undefined;
    });

    renderWithProviders([{ path: '/letters/:id/edit', element: <LegacyComposePage /> }], '/letters/l_qa_edit/edit');
    await waitFor(() => {
      const textareas = document.querySelectorAll('textarea');
      expect(textareas.length).toBeGreaterThan(0);
    });
  });

  it('LegacyLetterDetailPage 可渲染：展示信件主题', async () => {
    routeFetch((url) => {
      if (url.includes('/thread')) return jsonResponse({ threadId: 'l_qa_2', items: [], myRole: 'sender' });
      if (url.match(/\/letters\/[^?]+$/)) {
        return jsonResponse(
          baseLetter({ id: 'l_qa_2', status: 'DELIVERED', deliveredAt: NOW }),
        );
      }
      return undefined;
    });

    renderWithProviders([{ path: '/letters/:id', element: <LegacyLetterDetailPage /> }], '/letters/l_qa_2');
    await waitFor(() => {
      expect(screen.getByText(/关于十一月的风/)).toBeTruthy();
    });
  });

  it('SealPage 可渲染（工程师原本无测试）：展示主题与「确认封装」按钮', async () => {
    routeFetch((url) => {
      if (url.match(/\/letters\/[^?]+$/)) {
        return jsonResponse(baseLetter({ id: 'l_qa_seal', status: 'DRAFT' }));
      }
      return undefined;
    });

    renderWithProviders([{ path: '/seal/:id', element: <SealPage /> }], '/seal/l_qa_seal');
    await waitFor(() => {
      expect(screen.getByText(/关于十一月的风/)).toBeTruthy();
    });
    expect(screen.getByTestId('confirm-seal')).toBeTruthy();
  });
});
