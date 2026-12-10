/**
 * LetterComposer 组件测试。
 *
 * jsdom 对 execCommand 支持不完整，因此这里只验证结构、props 契约与
 * 不依赖选区的行为（标题输入、字数展示、错误提示、插槽过滤）。
 * 富文本格式化行为由 e2e 覆盖（见 README 说明）。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LetterComposer } from '../LetterComposer';

function renderComposer(overrides: Partial<React.ComponentProps<typeof LetterComposer>> = {}) {
  const props = {
    title: '',
    onTitleChange: vi.fn(),
    onChange: vi.fn(),
    ...overrides,
  };
  render(<LetterComposer {...props} />);
  return props;
}

describe('LetterComposer', () => {
  it('渲染工具栏、标题、正文、字数四个区域', () => {
    renderComposer();
    expect(screen.getByRole('toolbar', { name: '正文编辑工具栏' })).toBeDefined();
    expect(document.getElementById('letter-title')).not.toBeNull();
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

  it('标题输入回调 onTitleChange', () => {
    const props = renderComposer();
    const input = document.getElementById('letter-title') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '一封短信' } });
    expect(props.onTitleChange).toHaveBeenCalledWith('一封短信');
  });

  it('标题长度上限 100', () => {
    renderComposer();
    const input = document.getElementById('letter-title') as HTMLInputElement;
    expect(input.getAttribute('maxLength')).toBe('100');
  });

  it('bodyError 存在时渲染 alert 并关联 aria-describedby', () => {
    renderComposer({ bodyError: '请写下正文' });
    const editor = screen.getByRole('textbox', { name: '信件正文' });
    expect(editor.getAttribute('aria-describedby')).toBe('body-error');
    expect(screen.getByRole('alert').textContent).toBe('请写下正文');
  });

  it('disabled 时标题与正文不可编辑，工具栏按钮禁用', () => {
    renderComposer({ disabled: true });
    const input = document.getElementById('letter-title') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    const editor = screen.getByRole('textbox', { name: '信件正文' });
    expect(editor.getAttribute('contenteditable')).toBe('false');
    const bold = screen.getByRole('button', { name: '加粗' }) as HTMLButtonElement;
    expect(bold.disabled).toBe(true);
  });

  it('字数展示不带上限（不再出现 / 5000）', () => {
    renderComposer();
    expect(document.body.textContent).not.toContain('/ 5000');
  });
});
