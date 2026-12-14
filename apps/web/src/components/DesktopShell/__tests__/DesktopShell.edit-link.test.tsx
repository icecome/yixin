/**
 * 右键菜单的「编辑链接」（PRD P0-20 写入路径）。
 *
 * 行内编辑复用重命名的输入框机制，但改的是 `target` 而不是 `title`：
 * 两者共用一套 UI 时必须能从界面分辨当前在改什么，否则用户以为在改名字，
 * 提交后书签却指向了别处。
 */
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopShell } from '../DesktopShell';
import { useSessionStore } from '../../../features/session/session-store';
import {
  jsonResponse,
  makePanelItem,
  makePanelList,
  renderWithDesktopShell,
  type FetchMock,
} from '../../../test-utils/render-with-providers';

function signIn(): void {
  useSessionStore.setState({
    userId: 'u_test',
    tokens: {
      tokenType: 'Bearer',
      accessToken: 'token',
      accessTokenExpiresAt: '2026-12-13T23:00:00.000Z',
      refreshToken: 'refresh',
      refreshTokenExpiresAt: '2027-01-12T22:00:00.000Z',
    },
    user: null,
  });
}

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** 记录每次请求，便于断言 PATCH 的 body。 */
function recordingFetchMock(calls: Call[]): FetchMock {
  const item = makePanelItem({ id: 'p_edit', title: '示例书签', target: 'https://example.com/' });
  return async (input, init): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null;
    calls.push({ method, url, body });

    if (url.includes('/letters')) return jsonResponse({ items: [], nextCursor: null });
    if (url.includes('/panel/layout')) {
      return jsonResponse({
        ownerId: 'u_test',
        view: 'desktop',
        columns: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
    }
    if (method === 'PATCH' && url.includes('/panel/items/')) {
      return jsonResponse({ ...item, ...(body as Record<string, unknown>) });
    }
    if (url.includes('/panel/items')) return jsonResponse(makePanelList([item]));
    return jsonResponse({ error: { code: 'NOT_FOUND', message: '未 mock 的接口' } }, 404);
  };
}

describe('DesktopShell · 编辑链接', () => {
  beforeEach(() => {
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  it('右键「编辑链接」打开输入框，提交后 PATCH 的是 target', async () => {
    signIn();
    const calls: Call[] = [];
    vi.stubGlobal('fetch', recordingFetchMock(calls));

    const user = userEvent.setup();
    renderWithDesktopShell(<DesktopShell />);

    const bookmark = await screen.findByRole('button', { name: '示例书签' });
    await user.pointer({ keys: '[MouseRight]', target: bookmark });
    await user.click(await screen.findByRole('menuitem', { name: '编辑链接' }));

    const input = await screen.findByRole('textbox', { name: '编辑链接 示例书签' });
    expect((input as HTMLInputElement).value).toBe('https://example.com/');

    await user.clear(input);
    await user.type(input, 'https://example.org/new');
    await user.keyboard('{Enter}');

    await vi.waitFor(() => {
      const patch = calls.find((call) => call.method === 'PATCH');
      expect(patch).toBeDefined();
      expect(patch?.url).toContain('/panel/items/p_edit');
      expect(patch?.body).toEqual({ target: 'https://example.org/new' });
    });
  });

  it('重命名仍然只提交 title', async () => {
    signIn();
    const calls: Call[] = [];
    vi.stubGlobal('fetch', recordingFetchMock(calls));

    const user = userEvent.setup();
    renderWithDesktopShell(<DesktopShell />);

    const bookmark = await screen.findByRole('button', { name: '示例书签' });
    await user.pointer({ keys: '[MouseRight]', target: bookmark });
    await user.click(await screen.findByRole('menuitem', { name: '重命名' }));

    const input = await screen.findByRole('textbox', { name: '重命名 示例书签' });
    await user.clear(input);
    await user.type(input, '新名字{Enter}');

    await vi.waitFor(() => {
      const patch = calls.find((call) => call.method === 'PATCH');
      expect(patch?.body).toEqual({ title: '新名字' });
    });
  });
});
