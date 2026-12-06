/**
 * AuthPage 单测（F-01）：
 * - 注册模式下未勾选协议 → 提交按钮 disabled（"未勾选协议不可提交"）
 * - 勾选后可提交，成功后写入会话并按 profileCompleted 跳转
 * - 登录失败 401 → 展示错误文案
 * - 限流 429 → 展示"请求过于频繁"
 * - 切换登录/注册模式
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegisterResponse, UserProfile } from '@chisu/shared-types';

import { AuthPage } from '../AuthPage';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithProviders } from '../../../test-utils/render-with-providers';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  const now = new Date().toISOString();
  return {
    id: 'u_new',
    handle: 'newbie',
    email: 'new@chisu.test',
    displayName: '新笔友',
    avatarKey: null,
    interests: [],
    writingStyle: null,
    timezone: 'Asia/Shanghai',
    city: null,
    country: null,
    isSystem: false,
    profileCompleted: false,
    termsAcceptedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeRegisterResponse(overrides: Partial<RegisterResponse> = {}): RegisterResponse {
  return {
    user: makeProfile(),
    tokens: {
      tokenType: 'Bearer',
      accessToken: 'access-token-value',
      accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      refreshToken: 'refresh-token-value',
      refreshTokenExpiresAt: new Date(Date.now() + 2_592_000_000).toISOString(),
    },
    created: true,
    ...overrides,
  };
}

describe('AuthPage', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.getState().clearSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('注册模式：未勾选协议时提交按钮禁用', async () => {
    renderWithProviders([{ path: '/register', element: <AuthPage /> }], '/register?mode=register');

    const submit = (await screen.findByTestId('auth-submit')) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    // 填完邮箱密码仍不可提交
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'new@chisu.test' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'chisu1234' } });
    expect(submit.disabled).toBe(true);

    // 勾选协议后可提交
    fireEvent.click(screen.getByLabelText('同意隐私协议与用户协议'));
    await waitFor(() => expect(submit.disabled).toBe(false));
  });

  it('注册成功 → 写入会话并跳转身份配置页', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(makeRegisterResponse(), 201));

    renderWithProviders([{ path: '/register', element: <AuthPage /> }], '/register?mode=register');

    fireEvent.change(await screen.findByLabelText('邮箱'), { target: { value: 'new@chisu.test' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'chisu1234' } });
    fireEvent.click(screen.getByLabelText('同意隐私协议与用户协议'));
    fireEvent.click(screen.getByTestId('auth-submit'));

    await waitFor(() => {
      expect(useSessionStore.getState().tokens?.accessToken).toBe('access-token-value');
    });
    expect(useSessionStore.getState().userId).toBe('u_new');

    // 请求带 Idempotency-Key 头（幂等注册）
    const registerCall = fetchMock.mock.calls.find((call: unknown[]) =>
      String(call[0]).includes('/auth/register'),
    ) as [string, RequestInit] | undefined;
    expect(registerCall).toBeTruthy();
    const [, init] = registerCall as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBeTruthy();
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(init.body)) as { acceptedTerms: boolean; email: string };
    expect(body.acceptedTerms).toBe(true);
    expect(body.email).toBe('new@chisu.test');
  });

  it('注册返回 profileCompleted=true → 直接进信箱', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(makeRegisterResponse({ user: makeProfile({ profileCompleted: true }) }), 201),
    );

    renderWithProviders(
      [
        { path: '/register', element: <AuthPage /> },
        { path: '/mailbox', element: <p>信箱已打开</p> },
      ],
      '/register?mode=register',
    );

    fireEvent.change(await screen.findByLabelText('邮箱'), { target: { value: 'new@chisu.test' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'chisu1234' } });
    fireEvent.click(screen.getByLabelText('同意隐私协议与用户协议'));
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByText('信箱已打开')).toBeTruthy();
  });

  it('登录失败 → 展示后端错误文案', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(
        { error: { code: 'INVALID_CREDENTIALS', message: '邮箱或密码不正确', requestId: 'r1', details: {} } },
        401,
      ),
    );

    renderWithProviders([{ path: '/login', element: <AuthPage /> }], '/login');

    fireEvent.change(await screen.findByLabelText('邮箱'), { target: { value: 'alice@chisu.test' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong1234' } });
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByText('邮箱或密码不正确')).toBeTruthy();
  });

  it('限流 429 → 展示"请求过于频繁"', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(
        { error: { code: 'RATE_LIMITED', message: '请求过于频繁', requestId: 'r2', details: {} } },
        429,
      ),
    );

    renderWithProviders([{ path: '/login', element: <AuthPage /> }], '/login');

    fireEvent.change(await screen.findByLabelText('邮箱'), { target: { value: 'alice@chisu.test' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'chisu1234' } });
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByText(/请求过于频繁/)).toBeTruthy();
  });

  it('邮箱格式非法 → 本地拦截，不发请求', async () => {
    renderWithProviders([{ path: '/login', element: <AuthPage /> }], '/login');

    fireEvent.change(await screen.findByLabelText('邮箱'), { target: { value: 'not-an-email' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'chisu1234' } });
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByText('请填写有效邮箱')).toBeTruthy();
    // 只有 dev/users（开发态身份列表）被调用，没有登录/注册请求
    const authCalls = fetchMock.mock.calls.filter((call: unknown[]) =>
      String(call[0]).includes('/auth/'),
    );
    expect(authCalls.length).toBe(0);
  });

  it('可在登录与注册模式间切换', async () => {
    renderWithProviders([{ path: '/login', element: <AuthPage /> }], '/login');
    expect(await screen.findByText('回到你的信箱')).toBeTruthy();

    fireEvent.click(screen.getByTestId('auth-switch-mode'));
    expect(await screen.findByText('开始写第一封信')).toBeTruthy();

    fireEvent.click(screen.getByTestId('auth-switch-mode'));
    expect(await screen.findByText('回到你的信箱')).toBeTruthy();
  });
});
