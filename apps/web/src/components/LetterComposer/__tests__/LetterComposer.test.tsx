/**
 * LetterComposer 组件测试。
 *
 * 输入层是隐藏 textarea，jsdom 支持 setSelectionRange 与 input 事件，
 * 因此这里既能验证结构与 props 契约，也能验证输入、格式化、撤销三条主链路。
 * 与真实字体度量相关的观感（界栏对齐、竖排步进）由浏览器手测覆盖。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LetterComposer } from '../LetterComposer';

function renderComposer(overrides: Partial<React.ComponentProps<typeof LetterComposer>> = {}) {
  const props = {
    onChange: vi.fn(),
    ...overrides,
  };
  render(<LetterComposer {...props} />);
  return props;
}

describe('LetterComposer', () => {
  it('渲染工具栏、正文、字数三个区域，纸面不再有标题输入', () => {
    renderComposer();
    expect(screen.getByRole('toolbar', { name: '正文编辑工具栏' })).toBeDefined();
    expect(document.getElementById('letter-title')).toBeNull();
    expect(document.querySelector('[class*="titleWrap"]')).toBeNull();
    expect(screen.getByRole('textbox', { name: '信件正文' })).toBeDefined();
    expect(screen.getByText(/^0 字/)).toBeDefined();
  });

  it('工具栏渲染 8 个按钮，均为可访问名称', () => {
    renderComposer();
    const buttons = document.querySelectorAll('[role="toolbar"] button');
    expect(buttons.length).toBe(8);
    for (const button of Array.from(buttons)) {
      expect(button.getAttribute('aria-label')).toBeTruthy();
    }
  });

  it('可切换格式的按钮带 aria-pressed，其余不带', () => {
    renderComposer();
    const bold = screen.getByRole('button', { name: '加粗' });
    const undo = screen.getByRole('button', { name: '撤销' });
    expect(bold.getAttribute('aria-pressed')).toBe('false');
    expect(undo.getAttribute('aria-pressed')).toBeNull();
  });

  it('bodyError 存在时渲染 alert 并关联 aria-describedby', () => {
    renderComposer({ bodyError: '请写下正文' });
    const editor = screen.getByRole('textbox', { name: '信件正文' });
    expect(editor.getAttribute('aria-describedby')).toBe('body-error');
    expect(screen.getByRole('alert').textContent).toBe('请写下正文');
  });

  it('disabled 时正文不可编辑，工具栏按钮禁用', () => {
    renderComposer({ disabled: true });
    const editor = screen.getByRole('textbox', { name: '信件正文' }) as HTMLTextAreaElement;
    expect(editor.readOnly).toBe(true);
    const bold = screen.getByRole('button', { name: '加粗' }) as HTMLButtonElement;
    expect(bold.disabled).toBe(true);
  });

  it('字数展示不带上限（不再出现 / 5000）', () => {
    renderComposer();
    expect(document.body.textContent).not.toContain('/ 5000');
  });

  describe('输入与格式化', () => {
    function getInput(): HTMLTextAreaElement {
      return screen.getByRole('textbox', { name: '信件正文' }) as HTMLTextAreaElement;
    }

    function type(text: string): void {
      const input = getInput();
      input.value = text;
      fireEvent.input(input);
    }

    it('输入正文后回传白名单 HTML 与纯文本', () => {
      const props = renderComposer();
      type('见字如面');

      const payload = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(payload).toEqual({ html: '<p>见字如面</p>', text: '见字如面' });
      expect(screen.getByText(/^4 字/)).toBeDefined();
    });

    it('换行分成两段，段间不产生空段', () => {
      const props = renderComposer();
      type('第一行\n第二行');

      const payload = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(payload.html).toBe('<p>第一行</p><p>第二行</p>');
    });

    it('选中一段后点加粗，输出 strong 包裹', () => {
      const props = renderComposer();
      type('甲乙丙');
      const input = getInput();
      input.setSelectionRange(1, 3);
      fireEvent.select(input);
      fireEvent.click(screen.getByRole('button', { name: '加粗' }));

      const payload = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(payload.html).toBe('<p>甲<strong>乙丙</strong></p>');
      expect(screen.getByRole('button', { name: '加粗' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('再点一次加粗取消格式', () => {
      const props = renderComposer();
      type('甲乙丙');
      const input = getInput();
      input.setSelectionRange(0, 3);
      fireEvent.select(input);
      fireEvent.click(screen.getByRole('button', { name: '加粗' }));
      fireEvent.click(screen.getByRole('button', { name: '加粗' }));

      const payload = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(payload.html).toBe('<p>甲乙丙</p>');
      expect(screen.getByRole('button', { name: '加粗' }).getAttribute('aria-pressed')).toBe('false');
    });

    it('点列表按钮后每一行都变成列表项', () => {
      const props = renderComposer();
      type('一\n二');
      const input = getInput();
      input.setSelectionRange(0, 3);
      fireEvent.select(input);
      fireEvent.click(screen.getByRole('button', { name: '项目符号' }));

      const payload = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(payload.html).toBe('<ul><li>一</li><li>二</li></ul>');
    });

    it('撤销回退到上一步，重做再前进', () => {
      const props = renderComposer();
      type('初稿');
      const input = getInput();
      input.setSelectionRange(0, 2);
      fireEvent.select(input);
      fireEvent.click(screen.getByRole('button', { name: '加粗' }));
      expect(screen.getByRole('button', { name: '加粗' }).getAttribute('aria-pressed')).toBe('true');

      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      const undone = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(undone.html).toBe('<p>初稿</p>');

      fireEvent.click(screen.getByRole('button', { name: '重做' }));
      const redone = (props.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
      expect(redone.html).toBe('<p><strong>初稿</strong></p>');
    });

    it('initialHtml 挂载后写入并渲染成网格行', () => {
      const props = renderComposer({ initialHtml: '<blockquote><p>原信</p></blockquote><p><br></p>' });
      expect(getInput().value).toBe('原信\n');
      expect((props.onChange as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0);
    });
  });
});

/**
 * 稿格模式（窗口化写作视图）：没有纸、没有分页，滚动交给外部容器。
 *
 * 这些用例只锁定「结构分支与数据口径」，格纹与像素对齐由浏览器手测覆盖
 * （jsdom 不做布局，`clientHeight` 恒为 0，量到的都是兜底值）。
 */
describe('LetterComposer · 稿格模式', () => {
  it('不渲染翻页器：写作视图没有页的概念', () => {
    renderComposer({ freeform: true, freeSpan: 900 });
    expect(screen.queryByRole('navigation', { name: '编辑区翻页' })).toBeNull();
    expect(screen.queryByText(/上一页/)).toBeNull();
  });

  it('纸张模式仍渲染翻页器（默认行为不变）', () => {
    renderComposer();
    expect(screen.getByRole('navigation', { name: '编辑区翻页' })).toBeDefined();
  });

  it('内层 .scroller 标记 data-own-scroll=false，滚动权交给外部容器', () => {
    renderComposer({ freeform: true, freeSpan: 900 });
    const scroller = document.querySelector('[data-own-scroll]');
    expect(scroller?.getAttribute('data-own-scroll')).toBe('false');
  });

  it('纸张模式内层自持滚动', () => {
    renderComposer();
    const scroller = document.querySelector('[data-own-scroll]');
    expect(scroller?.getAttribute('data-own-scroll')).toBe('true');
  });

  it('每行字数随跨度变大而不减；同一跨度结果稳定', () => {
    const read = (): number => {
      const node = document.querySelector('[data-char-count]');
      const match = /每[行列] (\d+) 字/.exec(node?.textContent ?? '');
      return Number(match?.[1] ?? 0);
    };
    const { unmount } = render(<LetterComposer onChange={vi.fn()} freeform freeSpan={640} />);
    const narrow = read();
    unmount();
    render(<LetterComposer onChange={vi.fn()} freeform freeSpan={1200} />);
    const wide = read();
    expect(narrow).toBeGreaterThan(0);
    expect(wide).toBeGreaterThan(narrow);
  });

  it('字数语义改为「共 N 行」而不是「一页几行」', () => {
    renderComposer({ freeform: true, freeSpan: 900 });
    expect(screen.getByText(/共 \d+ 行/)).toBeDefined();
  });
});
