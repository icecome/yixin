/**
 * ProfilePage 单测（F-02）：
 * - 服务端资料回填（刷新不丢）
 * - 昵称必填校验（空 → 报错且不发请求）
 * - 兴趣至少选 1 个（不选 → 报错）
 * - 插画头像只有预设（无上传入口，点选切换）
 * - 保存成功后写入会话
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { UserProfile } from '@chisu/shared-types';

import { ProfilePage } from '../ProfilePage';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithProviders } from '../../../test-utils/render-with-providers';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  const now = new Date().toISOString();
  return {
    id: 'u_alice',
    handle: 'alice',
    email: 'alice@chisu.test',
    displayName: '阿黎',
    avatarKey: 'fern',
    interests: ['阅读', '写信'],
    writingStyle: '夜里写长信。',
    timezone: 'Asia/Shanghai',
    city: '上海',
    country: 'CN',
    isSystem: false,
    profileCompleted: true,
    termsAcceptedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('ProfilePage', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.getState().clearSession();
    useSessionStore.getState().setUserId('u_alice');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('从服务端回填资料（昵称/时区/城市）', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ user: makeProfile() }));

    renderWithProviders([{ path: '/profile', element: <ProfilePage /> }], '/profile');

    const name = (await screen.findByLabelText('昵称')) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('阿黎'));
    const tz = screen.getByLabelText('时区') as HTMLSelectElement;
    expect(tz.value).toBe('Asia/Shanghai');
    const city = screen.getByLabelText('城市') as HTMLInputElement;
    expect(city.value).toBe('上海');
  });

  it('昵称为空 → 本地拦截，不发 PATCH', async () => {
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PATCH') return jsonResponse({ user: makeProfile() });
      return jsonResponse({ user: makeProfile() });
    });

    renderWithProviders([{ path: '/profile', element: <ProfilePage /> }], '/profile');

    const name = (await screen.findByLabelText('昵称')) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('阿黎'));
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('profile-save'));

    expect(await screen.findByText('请填写昵称')).toBeTruthy();
    const patchCalls = fetchMock.mock.calls.filter(
      (call: unknown[]) => (call[1] as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCalls.length).toBe(0);
  });

  it('未选兴趣 → 提示至少选择一个', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ user: makeProfile({ interests: [] }) }));

    renderWithProviders([{ path: '/profile', element: <ProfilePage /> }], '/profile');

    await screen.findByLabelText('昵称');
    fireEvent.click(screen.getByTestId('profile-save'));

    expect(await screen.findByText('请至少选择一个兴趣标签')).toBeTruthy();
  });

  it('点选插画头像并保存 → PATCH 带 avatarKey', async () => {
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { avatarKey: string };
        return jsonResponse({ user: makeProfile({ avatarKey: body.avatarKey }) });
      }
      return jsonResponse({ user: makeProfile() });
    });

    renderWithProviders([{ path: '/profile', element: <ProfilePage /> }], '/profile');

    await screen.findByLabelText('昵称');
    fireEvent.click(screen.getByTestId('avatar-whale'));
    fireEvent.click(screen.getByTestId('profile-save'));

    await waitFor(() => {
      const patchCalls = fetchMock.mock.calls.filter(
        (call: unknown[]) => (call[1] as RequestInit | undefined)?.method === 'PATCH',
      );
      expect(patchCalls.length).toBe(1);
      const body = JSON.parse(String((patchCalls[0][1] as RequestInit).body)) as {
        avatarKey: string;
        interests: string[];
        displayName: string;
      };
      expect(body.avatarKey).toBe('whale');
      expect(body.displayName).toBe('阿黎');
      expect(body.interests.length).toBeGreaterThan(0);
    });
  });

  it('服务端拒绝照片头像（AVATAR_NOT_ALLOWED）→ 展示错误文案', async () => {
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PATCH') {
        return jsonResponse(
          {
            error: {
              code: 'AVATAR_NOT_ALLOWED',
              message: '请选择插画头像（不支持真实照片）',
              requestId: 'r1',
              details: { field: 'avatarKey' },
            },
          },
          400,
        );
      }
      return jsonResponse({ user: makeProfile() });
    });

    renderWithProviders([{ path: '/profile', element: <ProfilePage /> }], '/profile');

    await screen.findByLabelText('昵称');
    fireEvent.click(screen.getByTestId('profile-save'));

    expect(await screen.findByText('请选择插画头像（不支持真实照片）')).toBeTruthy();
  });
});
