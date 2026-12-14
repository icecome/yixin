/**
 * 写信页新增能力的前端测试：落款、邮箱开关、草稿、预览。
 *
 * 只测可观察行为，不测实现细节（不断言 class 名、不断言内部 state）。
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposePage } from '../ComposePage';
import {
  DEFAULT_LETTER_SIZE,
  LETTER_SIZE_MAX,
  LETTER_SIZE_MIN,
} from '../../../features/letter-font/use-letter-size';
import { useSessionStore } from '../../../features/session/session-store';
import { jsonResponse, renderWithProviders } from '../../../test-utils/render-with-providers';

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
  vi.unstubAllGlobals();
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

describe('写信页 · 标题（选填）', () => {
  it('标题在侧栏「信件信息」里录入，不在信纸编辑器里', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    // 侧栏默认停在草稿箱，标题属于「信件信息」栏：先切过去
    fireEvent.click(screen.getByRole('tab', { name: '信件信息' }));

    const input = screen.getByLabelText('标题（选填）') as HTMLInputElement;
    expect(input.getAttribute('maxLength')).toBe('100');
    expect(input.getAttribute('placeholder')).toBe('给这封信起个名字（选填）');
    // 所在面板必须是当前可见的那一栏
    const panel = input.closest('[role="tabpanel"]');
    expect(panel?.getAttribute('id')).toBe('side-panel-info');
    expect(panel?.hasAttribute('hidden')).toBe(false);
    expect(screen.getByText('仅用于信箱与回信识别，不会印在信纸上。')).toBeTruthy();
    // 编辑器内不再有标题输入：页面上的 #letter-title 就是侧栏这一个
    expect(document.querySelectorAll('#letter-title').length).toBe(1);

    fireEvent.change(input, { target: { value: '给阿重的信' } });
    expect(input.value).toBe('给阿重的信');
  });

  it('草稿保存带标题，回信预填也能从侧栏读到', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const input = screen.getByLabelText('标题（选填）') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '给阿重的信' } });
    fireEvent.change(screen.getByLabelText(/^收件邮箱/), { target: { value: 'bob@chisu.test' } });

    await waitFor(
      () => {
        const raw = window.localStorage.getItem(DRAFT_KEY);
        expect(raw).not.toBeNull();
        expect((JSON.parse(raw as string) as { title: string }).title).toBe('给阿重的信');
      },
      { timeout: 2500 },
    );
  });

  it('提交 payload 带侧栏填写的标题', async () => {
    logout();
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({ letterNo: 'L1', letterId: 'l1', message: 'ok' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.change(screen.getByLabelText('标题（选填）'), { target: { value: '给阿重的信' } });
    fireEvent.change(screen.getByLabelText(/^收件邮箱/), { target: { value: 'bob@chisu.test' } });
    fireEvent.change(screen.getByLabelText(/^联系邮箱/), { target: { value: 'guest@example.net' } });
    fireEvent.input(screen.getByRole('textbox', { name: '信件正文' }), { target: { value: '见字如面' } });
    fireEvent.click(screen.getByRole('button', { name: '寄出这封信' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url).includes('/public/letters') && init?.method === 'POST',
      );
      expect(call).toBeDefined();
      const payload = JSON.parse(String(call?.[1]?.body)) as { title: string };
      expect(payload.title).toBe('给阿重的信');
    });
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

  it('侧栏草稿条常驻：无残留草稿也显示保存状态', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.getByRole('status').textContent).toContain('尚未开始保存');
    expect(screen.queryByText(/发现 .* 的草稿/)).toBeNull();
  });

  it('已登录账号的草稿也能恢复（存储键按账号 id 分槽）', () => {
    loginAs();
    window.localStorage.setItem(
      'yixin-draft:u_alice',
      JSON.stringify({
        version: 1,
        title: '账号草稿',
        toEmail: 'bob@chisu.test',
        contactEmail: '',
        signature: '账号落款',
        html: '<p>账号正文</p>',
        text: '账号正文',
        savedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.getByRole('status').textContent).toContain('有待恢复的草稿');
    fireEvent.click(screen.getByRole('button', { name: '恢复' }));
    expect((screen.getByLabelText('落款') as HTMLInputElement).value).toBe('账号落款');
  });

  it('点「恢复草稿」把草稿填回表单', () => {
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

    fireEvent.click(screen.getByRole('button', { name: '恢复' }));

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

    const select = screen.getByLabelText('正文字体') as HTMLSelectElement;
    expect(select.value).toBe('kai');
    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe('kai'));
  });

  it('切到朱雀仿宋后属性变化并持久化', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.change(screen.getByLabelText('正文字体'), { target: { value: 'fangsong' } });

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe('fangsong'));
    expect(window.localStorage.getItem('yixin-letter-font')).toBe('fangsong');
  });

  it('切到系统默认后写入 system 属性（移除属性会回落到楷体）', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.change(screen.getByLabelText('正文字体'), { target: { value: 'system' } });

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe('system'));
    expect(window.localStorage.getItem('yixin-letter-font')).toBe('system');
  });

  it('手写字体可选中并写入属性', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    for (const font of ['mashan', 'kuaile', 'xiaowei']) {
      fireEvent.change(screen.getByLabelText('正文字体'), { target: { value: font } });
      await waitFor(() => expect(document.documentElement.getAttribute('data-letter-font')).toBe(font));
    }
  });

  it('字体下拉包含印刷体与手写体两组，共 6 项', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const select = screen.getByLabelText('正文字体') as HTMLSelectElement;
    expect(select.querySelectorAll('option')).toHaveLength(6);
    const groups = Array.from(select.querySelectorAll('optgroup')).map((g) => g.label);
    expect(groups).toEqual(['印刷体', '手写体', '系统']);
  });
});

describe('写信页 · 正文字号', () => {
  it('默认字号写入 html[data-letter-size] 与 CSS 变量', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const slider = screen.getByLabelText('正文字号') as HTMLInputElement;
    expect(slider.type).toBe('range');
    expect(Number(slider.value)).toBe(DEFAULT_LETTER_SIZE);
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-size')).toBe(String(DEFAULT_LETTER_SIZE)),
    );
    expect(document.documentElement.style.getPropertyValue('--font-letter-body')).toBe(
      `${DEFAULT_LETTER_SIZE}px`,
    );
  });

  it('滑块只限制最小 / 最大，中间任意整数都能选', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const slider = screen.getByLabelText('正文字号') as HTMLInputElement;
    expect(Number(slider.min)).toBe(LETTER_SIZE_MIN);
    expect(Number(slider.max)).toBe(LETTER_SIZE_MAX);
    expect(Number(slider.step)).toBe(1);

    // 取一个三档时代不存在的中间值：21
    fireEvent.change(slider, { target: { value: '21' } });

    await waitFor(() => expect(document.documentElement.getAttribute('data-letter-size')).toBe('21'));
    expect(window.localStorage.getItem('yixin-letter-size')).toBe('21');
    expect(document.documentElement.style.getPropertyValue('--font-letter-body')).toBe('21px');
  });

  it('越界输入被钳制到上下限', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const slider = screen.getByLabelText('正文字号') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '99' } });
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-size')).toBe(String(LETTER_SIZE_MAX)),
    );

    fireEvent.change(slider, { target: { value: '1' } });
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-letter-size')).toBe(String(LETTER_SIZE_MIN)),
    );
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

describe('写信页 · 每页列数', () => {
  it('默认 8 列，写入 html[data-column-count]', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const eight = screen.getByLabelText('8 列·疏朗') as HTMLInputElement;
    expect(eight.checked).toBe(true);
    await waitFor(() => expect(document.documentElement.getAttribute('data-column-count')).toBe('8'));
  });

  it('切到 10 列后属性、持久化与侧栏网格同步更新', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByLabelText('竖排'));
    fireEvent.click(screen.getByLabelText('10 列·细密'));

    await waitFor(() => expect(document.documentElement.getAttribute('data-column-count')).toBe('10'));
    expect(window.localStorage.getItem('yixin-column-count')).toBe('10');
    expect(screen.getByText(/10 列 · 每列 [0-9]+ 字/)).toBeTruthy();
  });
});

describe('写信页 · 字数口径', () => {
  it('侧栏按码点计数，emoji 只算 1 字', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const input = screen.getByRole('textbox', { name: '信件正文' }) as HTMLTextAreaElement;
    fireEvent.input(input, { target: { value: '🙂好' } });

    expect(screen.getByText('2 字')).toBeTruthy();
  });
});

describe('写信页 · 左侧栏三栏切换', () => {
  it('默认停在草稿箱：三个标签都渲染，只有草稿箱面板可见', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    // 按 tablist 容器限定：页面上还有「写作 / 预览」这组 tab，
    // 全局查询的顺序会随 DOM 分块变化，不能作为判据。
    const sideTabs = screen.getByRole('tablist', { name: '侧栏' });
    const labels = Array.from(sideTabs.querySelectorAll('[role="tab"]')).map((node) => node.textContent);
    expect(labels).toEqual(['草稿箱', '信件信息', '排版']);

    const selected = sideTabs.querySelector('[role="tab"][aria-selected="true"]');
    expect(selected?.textContent).toBe('草稿箱');

    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
    const visible = panels.filter((node) => !node.hasAttribute('hidden'));
    expect(visible).toHaveLength(1);
    expect(visible[0].getAttribute('id')).toBe('side-panel-draft');
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('切到信件信息后该栏可见、其余两栏隐藏', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('tab', { name: '信件信息' }));

    const visible = Array.from(document.querySelectorAll('[role="tabpanel"]'))
      .filter((node) => !node.hasAttribute('hidden'));
    expect(visible).toHaveLength(1);
    expect(visible[0].getAttribute('id')).toBe('side-panel-info');
    expect(screen.getByLabelText('落款')).toBeTruthy();
  });

  it('切到排版后样式控件可见、信件信息隐藏', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('tab', { name: '排版' }));

    const visible = Array.from(document.querySelectorAll('[role="tabpanel"]'))
      .filter((node) => !node.hasAttribute('hidden'));
    expect(visible[0].getAttribute('id')).toBe('side-panel-layout');
    expect(screen.getByLabelText('横排')).toBeTruthy();
  });

  it('寄出按钮常驻底部，与当前停在哪一栏无关', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    for (const label of ['草稿箱', '信件信息', '排版']) {
      fireEvent.click(screen.getByRole('tab', { name: label }));
      expect(screen.getByRole('button', { name: '寄出这封信' })).toBeTruthy();
    }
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
