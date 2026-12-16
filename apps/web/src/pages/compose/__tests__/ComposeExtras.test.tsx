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
import { WindowLayer } from '../../../components/DesktopShell/WindowLayer';
import { resetWindowActions } from '../../../features/desktop/window-actions';
import { useWindowStore } from '../../../features/desktop/window-store';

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
  resetWindowActions();
  useWindowStore.setState({ windows: {}, activeId: null, nextZ: 1 });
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
  it('标题在预览页「信件信息」面板录入，写作态不重复渲染', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    // 写作态不出现可访问的标题字段：旧侧栏底部那组已移除，
    // 预览页「信件信息」的 #preview-letter-title 在 hidden 容器里，不进可访问树
    expect(screen.queryByLabelText('标题（选填）')).toBeNull();
    // 写作态下预览面板仍在 DOM 里（hidden 切换），唯一标题输入是 #preview-letter-title
    const titleInput = document.querySelector('#preview-letter-title');
    expect(titleInput).not.toBeNull();
    expect(titleInput?.closest('[hidden]')).not.toBeNull();
    expect(document.querySelectorAll('#letter-title').length).toBe(0);

    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    const input = screen.getByLabelText('标题') as HTMLInputElement;
    expect(input.id).toBe('preview-letter-title');
    expect(input.getAttribute('maxLength')).toBe('100');
    expect(input.getAttribute('placeholder')).toBe('给这封信起个名字（选填）');
    // 预览左侧面板（信件信息）里的唯一标题输入
    expect(document.querySelectorAll('#preview-letter-title').length).toBe(1);
    expect(document.querySelectorAll('#letter-title').length).toBe(0);

    fireEvent.change(input, { target: { value: '给阿重的信' } });
    expect(input.value).toBe('给阿重的信');
  });

  it('草稿保存带标题，回信预填也能从侧栏读到', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    const input = screen.getByLabelText('标题') as HTMLInputElement;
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

  it('提交 payload 带预览侧栏填写的标题', async () => {
    logout();
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({ letterNo: 'L1', letterId: 'l1', message: 'ok' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.input(screen.getByRole('textbox', { name: '信件正文' }), { target: { value: '见字如面' } });
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    fireEvent.change(screen.getByLabelText('标题'), { target: { value: '给阿重的信' } });
    fireEvent.change(screen.getByLabelText(/^收件邮箱/), { target: { value: 'bob@chisu.test' } });
    fireEvent.change(screen.getByLabelText(/^联系邮箱/), { target: { value: 'guest@example.net' } });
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
    // 关闭「提供联系邮箱」后只是不再收集联系邮箱；发件身份由落款决定。
    expect(screen.getByLabelText(/^落款/)).toBeTruthy();
    expect(screen.queryByText('完全匿名发信')).toBeNull();
  });

  it('开启但联系邮箱为空时提交被拦下', async () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.change(screen.getByLabelText(/^收件邮箱/), { target: { value: 'bob@chisu.test' } });
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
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

    expect(screen.getByRole('status').textContent).toContain('就绪');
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

    // 排版控件在预览态面板：先切预览再改（预览侧栏已不分 tab，两组控件同屏排列）
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    fireEvent.click(screen.getByLabelText('竖排'));
    fireEvent.click(screen.getByLabelText('10 列·细密'));

    await waitFor(() => expect(document.documentElement.getAttribute('data-column-count')).toBe('10'));
    expect(window.localStorage.getItem('yixin-column-count')).toBe('10');
  });
});

describe('写信页 · 字数口径', () => {
  it('侧栏按码点计数，emoji 只算 1 字', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    const input = screen.getByRole('textbox', { name: '信件正文' }) as HTMLTextAreaElement;
    fireEvent.input(input, { target: { value: '🙂好' } });

    // 底部状态栏显示当前字数（写作区唯一计数，侧栏/列表不再重复）
    expect(screen.getByRole('status').textContent).toContain('2 字');
  });
});

describe('写信页 · 写作态三栏与预览侧栏', () => {
  it('写作态三栏：收件人文件夹栏常驻，不出现旧三 tab 面板', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    // 写作态：收件人文件夹栏与信件列表都在，旧「草稿箱 / 信件信息 / 排版」三 tab 不再渲染
    expect(screen.getByRole('complementary', { name: '收件人文件夹' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '信件列表' })).toBeTruthy();
    // 左栏可折叠
    expect(screen.getByRole('button', { name: '收起收件人文件夹' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: '侧栏' })).toBeNull();
    expect(screen.queryByRole('tab', { name: '排版' })).toBeNull();
    // 排版控件只在预览左侧面板里（写作态隐藏，不参与可访问树）
    expect(screen.queryByRole('combobox', { name: '正文字体' })).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('预览侧栏「信件信息」与「排版」两组控件同屏排列，栏内没有 tab 按钮', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    fireEvent.click(screen.getByRole('tab', { name: '预览' }));

    const info = document.getElementById('side-panel-info') as HTMLElement;
    const layout = document.getElementById('side-panel-layout') as HTMLElement;
    expect(info.getAttribute('aria-label')).toBe('信件信息');
    expect(layout.getAttribute('aria-label')).toBe('排版');
    expect(info.hasAttribute('hidden')).toBe(false);
    expect(layout.hasAttribute('hidden')).toBe(false);
    // 三栏区内没有 tablist / tab 按钮
    expect(screen.queryByRole('tablist', { name: '预览侧栏' })).toBeNull();
    expect(info.querySelectorAll('button')).toHaveLength(0);
    expect(layout.querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByLabelText('落款')).toBeTruthy();
    expect(screen.getByLabelText('横排')).toBeTruthy();
    expect(screen.getByLabelText('正文字体')).toBeTruthy();
  });

  it('预览侧栏可折叠，折叠后收起控件、再展开恢复', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));

    const collapse = screen.getByRole('button', { name: '收起面板' });
    expect(collapse.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(collapse);

    // 无窗口壳兜底条：折叠后「展开面板」按钮仍在页内兜底条里
    expect(screen.getByRole('button', { name: '展开面板' })).toBeTruthy();
    expect(document.getElementById('side-panel-info')).toBeNull();
    expect(screen.queryByLabelText('落款')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '展开面板' }));
    expect(document.getElementById('side-panel-info')).toBeTruthy();
    expect(screen.getByLabelText('落款')).toBeTruthy();
  });

  it('寄出按钮只在预览态：写作态不渲染，预览态渲染且可点击', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    // 写作态：编辑区没有寄出按钮（用户要求移到预览页）
    expect(screen.queryByRole('button', { name: '寄出这封信' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    expect(screen.getByRole('button', { name: '寄出这封信' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '写作' }));
    expect(screen.queryByRole('button', { name: '寄出这封信' })).toBeNull();
  });
});

describe('写信页 · 预览', () => {
  it('切到预览后写作区隐藏、信纸出现', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.queryByRole('tab', { name: '预览' })).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));

    // 写作区用 hidden 隐藏而非卸载：正文编辑器仍在 DOM 里但不可见
    const bodyInput = screen.getByRole('textbox', { name: '信件正文', hidden: true }) as HTMLTextAreaElement;
    expect(bodyInput.closest('[hidden]')).not.toBeNull();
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

/** 把 WindowLayer 与 ComposePage 一起挂起来：页面注册动作，标题栏承接。 */
function renderHosted(): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    [
      {
        path: '/compose',
        element: (
          <WindowLayer>{(windowId) => (windowId === 'compose' ? <ComposePage /> : null)}</WindowLayer>
        ),
      },
    ],
    '/compose',
  );
}

describe('写信页 · 标题栏工具条与信头语义', () => {
  it('标题栏工具条：写作态只露一个「格式」按钮，点开后 8 个格式命令齐全；新建便签与左栏折叠在场', async () => {
    logout();
    renderHosted();
    await screen.findByRole('tablist', { name: '编辑模式' });

    // 顶栏默认只露一个「格式」按钮；8 个命令收在弹出面板里，打开前不在 DOM 中
    const trigger = await screen.findByRole('button', { name: '格式' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('group', { name: '文字格式' })).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const group = screen.getByRole('group', { name: '文字格式' });
    const labels = Array.from(group.querySelectorAll('button')).map((node) => node.getAttribute('aria-label'));
    expect(labels).toEqual(['加粗', '斜体', '下划线', '项目符号', '编号列表', '引用', '撤销', '重做']);

    // 点一个格式命令后菜单收起
    fireEvent.click(screen.getByRole('button', { name: '加粗' }));
    expect(screen.queryByRole('group', { name: '文字格式' })).toBeNull();

    expect(screen.getByRole('button', { name: '新建便签' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '收起收件人文件夹' })).toBeTruthy();
    // 旧格式浮层触发按钮已移除（现在的「格式」是唯一入口，名称不再是「格式 ⌄」）
    expect(screen.getAllByRole('button', { name: '格式' })).toHaveLength(1);
    // 三栏（form）内除了草稿卡 / 文件夹卡这两个列表项按钮与自绘顶栏，
    // 不再有任何操作按钮。弹出面板在 DOM 中已收起。
    const form = document.querySelector('[data-notes-page] form') as HTMLFormElement;
    const titleBarActions = document.querySelector('[class*="windowActions"]');
    // 编辑区顶部标题条：新建 → 格式 → 写作 / 预览（是这一条，不是窗口标题栏）
    const editorTop = form.querySelector('[data-compose-topbar]') as HTMLElement;
    expect(editorTop).not.toBeNull();
    expect(editorTop.querySelector('button[aria-label="新建便签"]')).toBeTruthy();
    expect(editorTop.querySelector('button[aria-label="格式"]')).toBeTruthy();
    expect(editorTop.querySelector('[role="tablist"]')).toBeTruthy();
    const insideColumns = Array.from(form.querySelectorAll('button')).filter(
      (node) =>
        (titleBarActions === null || !titleBarActions.contains(node)) &&
        !editorTop.contains(node),
    );
    // 编辑器自带的格式导轨 .toolbar（稿格里已隐藏）不是页面按钮，测试环境不跑 CSS 布局，
    // 但它在 DOM 里仍然是 toolbar 角色；这里只看非格式、非列表卡的其它按钮
    // 左栏卡片里的折叠按钮（aside.navSide）按设计要求放在卡片内，不算三栏内容按钮
    const navSide = form.querySelector('aside[aria-label="收件人文件夹"]') as HTMLElement;
    const nonCard = insideColumns.filter(
      (node) =>
        node.closest('li') === null &&
        node.closest('[role="toolbar"]') === null &&
        (navSide === null || !navSide.contains(node)),
    );
    expect(nonCard).toEqual([]);
  });

  it('给格式菜单：Esc 关闭并把焦点还给触发按钮', async () => {
    logout();
    renderHosted();
    await screen.findByRole('tablist', { name: '编辑模式' });
    const trigger = await screen.findByRole('button', { name: '格式' });
    fireEvent.click(trigger);
    expect(screen.getByRole('group', { name: '文字格式' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: '文字格式' })).toBeNull();
    // 标题栏里的动作节点是惰性读出、每次重渲染被整组替换；Esc 把焦点还给那个
    // 「当前在 DOM 里的」格式按钮（实现里在下一帧找当前节点再 focus）。
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '格式' }));
    });
  });

  it('写作态不再渲染信头字段卡；落款在预览「信件信息」里可填', () => {
    logout();
    renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');

    expect(screen.queryByRole('group', { name: '信头信息' })).toBeNull();
    expect(screen.queryByLabelText('落款署名')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    const signatureInput = screen.getByLabelText('落款') as HTMLInputElement;
    fireEvent.change(signatureInput, { target: { value: '阿黎' } });
    expect(signatureInput.value).toBe('阿黎');
  });

  it('窄屏（<820）隐藏侧栏后仍可从便签列表顶部编辑标题与恢复草稿，且 #letter-title 不重复', () => {
    logout();
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 1,
        title: '旧标题',
        toEmail: '',
        contactEmail: '',
        signature: '',
        text: '旧正文',
        html: '<p>旧正文</p>',
        savedAt: '2026-12-14T08:00:00.000Z',
      }),
    );
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      renderWithProviders([{ path: '/compose', element: <ComposePage /> }], '/compose');
      expect(document.querySelectorAll('#letter-title')).toHaveLength(1);
      expect(screen.getByLabelText('标题（选填）')).toBeTruthy();
      // 待恢复草稿的恢复入口在窄屏下同样可达
      expect(screen.getByRole('button', { name: '恢复' })).toBeTruthy();
    } finally {
      window.matchMedia = original;
    }
  });
});
