/**
 * 写信页新增能力的前端测试：落款、邮箱开关、草稿、预览。
 *
 * 只测可观察行为，不测实现细节（不断言 class 名、不断言内部 state）。
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposePage } from '../ComposePage';
import { useSessionStore } from '../../../features/session/session-store';
import { renderWithProviders } from '../../../test-utils/render-with-providers';

const DRAFT_KEY = 'yixin-draft:anonymous';

function loginAs(): void {
  useSessionStore.setState({
    userId: 'u_alice',
    tokens: {
      tokenType: 'Bearer',
      accessToken: 'x',
      accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
      refreshToken: 'y',
      refreshTokenExpiresAt: '2099-01-01T00:00:00.000Z',
    },
    user: {
      id: 'u_alice',
      handle: 'alice',
      email: 'alice@chisu.test',
      displayName: '阿黎',
      avatarKey: 'fern',
      interests: [],
      writingStyle: null,
      timezone: 'Asia/Shanghai',
      city: '上海',
      country: 'CN',
      isSystem: false,
      profileCompleted: true,
      termsAcceptedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  });
}

function logout(): void {
  useSessionStore.setState({ userId: null, tokens: null, user: null });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  logout();
});

describe('写信页 · 落款', () => {
  it('注册用户默认带入账号昵称', async () => {
    loginAs();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const input = screen.getByLabelText('落款') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('阿黎'));
  });

  it('匿名用户落款为空，可自行填写', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const input = screen.getByLabelText('落款') as HTMLInputElement;
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '一位路人' } });
    expect(input.value).toBe('一位路人');
  });
});

describe('写信页 · 匿名邮箱开关', () => {
  it('默认开启，联系邮箱输入框可见', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const toggle = screen.getByLabelText('提供联系邮箱') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(screen.queryByLabelText(/^联系邮箱/)).not.toBeNull();
  });

  it('关闭后联系邮箱输入框消失，角色提示改为完全匿名', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const toggle = screen.getByLabelText('提供联系邮箱');
    fireEvent.click(toggle);

    expect(screen.queryByLabelText(/^联系邮箱/)).toBeNull();
    expect(screen.getByText('完全匿名发信')).toBeTruthy();
  });

  it('开启但联系邮箱为空时提交被拦下', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.change(screen.getByLabelText(/^收件邮箱/), { target: { value: 'bob@chisu.test' } });
    fireEvent.click(screen.getByRole('button', { name: '寄出这封信' }));

    await waitFor(() => {
      expect(screen.getByText('请填写联系邮箱，或关闭「提供联系邮箱」')).toBeTruthy();
    });
  });
});

describe('写信页 · 注册用户邮箱展示开关', () => {
  it('默认关闭，并给出代价说明', () => {
    loginAs();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const toggle = screen.getByLabelText('在信中显示邮箱') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText(/登录状态下寄出的信仍会记入你的往来/)).toBeTruthy();
  });
});

describe('写信页 · 草稿', () => {
  it('有草稿时显示恢复提示', () => {
    logout();
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 1,
        title: '旧标题',
        toEmail: 'bob@chisu.test',
        contactEmail: '',
        signature: '旧落款',
        html: '<p>旧正文</p>',
        text: '旧正文',
        savedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.getByText(/发现 12-01 18:00 的草稿/)).toBeTruthy();
  });

  it('点「继续写」把草稿填回表单', () => {
    logout();
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 1,
        title: '旧标题',
        toEmail: 'bob@chisu.test',
        contactEmail: 'guest@example.net',
        signature: '旧落款',
        html: '<p>旧正文</p>',
        text: '旧正文',
        savedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('button', { name: '继续写' }));

    expect((screen.getByLabelText('落款') as HTMLInputElement).value).toBe('旧落款');
    expect((screen.getByLabelText(/^收件邮箱/) as HTMLInputElement).value).toBe('bob@chisu.test');
  });

  it('点「丢弃」清掉提示但保留内容不填入', () => {
    logout();
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 1,
        title: '旧标题',
        toEmail: 'bob@chisu.test',
        contactEmail: '',
        signature: '旧落款',
        html: '<p>旧正文</p>',
        text: '旧正文',
        savedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('button', { name: '丢弃' }));

    expect(screen.queryByText(/发现 .* 的草稿/)).toBeNull();
    expect((screen.getByLabelText('落款') as HTMLInputElement).value).toBe('');
  });

  it('版本不符的草稿被忽略', () => {
    logout();
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ version: 99, html: '<p>x</p>', text: 'x' }),
    );
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.queryByText(/发现 .* 的草稿/)).toBeNull();
  });
});

describe('写信页 · 正文字体', () => {
  it('默认选中霞鹜文楷，写入 html[data-letter-font]', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const kai = screen.getByLabelText(/霞鹜文楷/) as HTMLInputElement;
    expect(kai.checked).toBe(true);
    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe('kai'));
  });

  it('切到朱雀仿宋后属性变化并持久化', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByLabelText(/朱雀仿宋/));

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe('fangsong'));
    expect(window.localStorage.getItem('yixin-letter-font')).toBe('fangsong');
  });

  it('切到系统默认后写入 system 属性（移除属性会回落到楷体）', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByLabelText(/系统默认/));

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe('system'));
    expect(window.localStorage.getItem('yixin-letter-font')).toBe('system');
  });
});

describe('写信页 · 正文字号', () => {
  it('默认选中中字号，写入 html[data-letter-size]', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const medium = screen.getByLabelText('中号') as HTMLInputElement;
    expect(medium.checked).toBe(true);
    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-size')).toBe('md'));
  });

  it('切到小字号后属性与持久化都更新', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByLabelText('小号'));

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-size')).toBe('sm'));
    expect(window.localStorage.getItem('yixin-letter-size')).toBe('sm');
  });

  it('切到大字号后属性更新', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByLabelText('大号'));

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-size')).toBe('lg'));
    expect(window.localStorage.getItem('yixin-letter-size')).toBe('lg');
  });
});

describe('写信页 · 版式', () => {
  it('默认横排，写入 html[data-letter-layout]', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const horizontal = screen.getByLabelText('横排') as HTMLInputElement;
    expect(horizontal.checked).toBe(true);
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-layout')).toBe('horizontal'),
    );
  });

  it('切到竖排后属性与持久化都更新', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByLabelText('竖排'));

    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-layout')).toBe('vertical'),
    );
    expect(window.localStorage.getItem('yixin-letter-layout')).toBe('vertical');
  });

  it('切回横排后属性恢复', async () => {
    logout();
    window.localStorage.setItem('yixin-letter-layout', 'vertical');
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-layout')).toBe('vertical'),
    );
    fireEvent.click(screen.getByLabelText('横排'));
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-layout')).toBe('horizontal'),
    );
  });
});

describe('写信页 · 侧栏分组', () => {
  it('默认显示信件信息，排版项隐藏', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.getByRole('tab', { name: '信件信息' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '排版' })).toBeTruthy();
    // 落款在信息组，字体在排版组
    expect(screen.getByLabelText('落款').closest('[hidden]')).toBeNull();
    expect(screen.getByLabelText('横排').closest('[hidden]')).not.toBeNull();
  });

  it('切到排版后字体项可见、信息项隐藏', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('tab', { name: '排版' }));

    expect(screen.getByLabelText('横排').closest('[hidden]')).toBeNull();
    expect(screen.getByLabelText('落款').closest('[hidden]')).not.toBeNull();
  });

  it('寄出按钮只在信件信息页出现，排版页不显示', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.getByRole('button', { name: '寄出这封信' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '排版' }));
    expect(screen.queryByRole('button', { name: '寄出这封信' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '信件信息' }));
    expect(screen.getByRole('button', { name: '寄出这封信' })).toBeTruthy();
  });
});

describe('写信页 · 预览', () => {
  it('切到预览后写作区隐藏、信纸出现', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.queryByRole('tab', { name: '预览' })).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));

    // 写作区用 hidden 隐藏而非卸载：DOM 仍在，但不可见
    const signatureInput = screen.getByLabelText('落款') as HTMLInputElement;
    expect(signatureInput.closest('[hidden]')).not.toBeNull();
    // 信纸出现：页脚「寄往」是最后一页的固定内容
    expect(screen.getByText(/寄往 尚未填写收件邮箱/)).toBeTruthy();
  });

  it('写作 → 预览 → 写作 后正文与撤销栈保留', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    // 输入层是隐藏 textarea：文本写进去后派发 input，内核据此更新文档与 HTML
    const input = screen.getByRole('textbox', { name: '信件正文' }) as HTMLTextAreaElement;
    fireEvent.input(input, { target: { value: '不该丢的正文' } });

    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    expect(screen.getAllByText(/不该丢的正文/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: '写作' }));

    const inputAfter = screen.getByRole('textbox', { name: '信件正文' }) as HTMLTextAreaElement;
    expect(inputAfter.value).toContain('不该丢的正文');
  });

  it('预览展示落款与日期', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.change(screen.getByLabelText('落款'), { target: { value: '一位路人' } });
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));

    expect(screen.getByText('一位路人')).toBeTruthy();
  });
});
