/**
 * 桌面状态浮层（PRD P1-02）：三项数据必须来自真实接口，缺失时渲染占位。
 *
 * 这层的假通过风险在于「有数字就算过」：写死 `0 封在途`、`在线` 在视觉上与真实
 * 数据无从分辨，因此断言分成三类 —— 数值来自响应、占位符是 `—` 而非 0、
 * 连接状态随查询状态切换。
 */
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LetterSummary } from '@chisu/shared-types';

import { DesktopStatus } from '../DesktopStatus';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithDesktopShell } from '../../../test-utils/render-with-providers';

/** 造一封信，只覆写用例关心的字段，其余按契约填稳定值。 */
function letter(overrides: Partial<LetterSummary> = {}): LetterSummary {
  return {
    id: 'l_1',
    box: 'sent',
    status: 'SENT',
    subject: null,
    preview: '预览',
    sender: { id: 'u_1', displayName: '甲' },
    recipient: { id: 'u_2', displayName: '乙' },
    etaAt: null,
    deliveredAt: null,
    openedAt: null,
    sentAt: '2026-12-01T00:00:00.000Z',
    recallDeadlineAt: null,
    rootLetterId: null,
    hasUnreadReply: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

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

describe('DesktopStatus · P1-02 状态浮层', () => {
  beforeEach(() => {
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useSessionStore.setState({ userId: null, tokens: null, user: null });
  });

  it('访客态整块不渲染', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderWithDesktopShell(<DesktopStatus authenticated={false} />);

    expect(screen.queryByRole('complementary', { hidden: true })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('在途数只数 SENT 与 IN_TRANSIT，ETA 取最小非空值', async () => {
    signIn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          items: [
            letter({ id: 'l_1', status: 'SENT', etaAt: '2026-12-20T10:00:00.000Z' }),
            letter({ id: 'l_2', status: 'IN_TRANSIT', etaAt: '2026-12-18T09:00:00.000Z' }),
            letter({ id: 'l_3', status: 'DELIVERED', etaAt: null }),
          ],
          nextCursor: null,
        }),
      ),
    );

    renderWithDesktopShell(<DesktopStatus authenticated />);

    const panel = await screen.findByRole('complementary', { hidden: true });
    // 浮层在数据回来之前就以「连接中」渲染，因此必须等状态收敛再断言数值。
    await vi.waitFor(() => {
      expect(panel.textContent).toContain('在途 2');
    });
    // 取的是最早那封（12-18）而不是列表首项（12-20）。只比对日期部分：
    // 具体时刻随运行环境的时区变化，硬编码时分会让用例在别的时区红。
    expect(panel.textContent).toContain('12-18');
    expect(panel.textContent).not.toContain('12-20');
    expect(panel.textContent).toContain('在线');
  });

  it('字段缺失时渲染占位而不是 0', async () => {
    signIn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ items: [], nextCursor: null })),
    );

    renderWithDesktopShell(<DesktopStatus authenticated />);

    const panel = await screen.findByRole('complementary', { hidden: true });
    await vi.waitFor(() => {
      expect(panel.textContent).toContain('在途 0');
    });
    expect(panel.textContent).toContain('预计 —');
  });

  it('请求失败时连接状态显示离线', async () => {
    signIn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: { code: 'INTERNAL_ERROR', message: '坏了' } }, 500)),
    );

    renderWithDesktopShell(<DesktopStatus authenticated />);

    const panel = await screen.findByRole('complementary', { hidden: true });
    await vi.waitFor(() => {
      expect(panel.textContent).toContain('离线');
    });
    expect(panel.textContent).toContain('预计 —');
  });
});
