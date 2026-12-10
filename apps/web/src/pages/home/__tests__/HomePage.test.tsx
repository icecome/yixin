/**
 * HomePage 结构测试。
 *
 * 本轮首页要求：
 * - 整屏只有动画，不渲染任何标题、按钮、文案；
 * - 动画必须自己跑起来（不依赖任何开关）；
 * - 旧 Hero 的文案与标记全部移除。
 */
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HomePage } from '../HomePage';

function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HomePage 结构', () => {
  it('首页只有一个根节点，且是动画舞台', () => {
    const { container } = renderHome();
    const root = container.firstElementChild as HTMLElement;
    expect(root).toBeTruthy();
    expect(root.tagName).toBe('DIV');
    expect(root.getAttribute('data-done')).toBe('false');
  });

  it('舞台里只有一个 canvas，且对辅助技术隐藏', () => {
    const { container } = renderHome();
    const root = container.firstElementChild as HTMLElement;
    expect(root.children.length).toBe(1);
    const canvas = root.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('aria-hidden')).toBe('true');
  });

  it('不渲染任何文本内容：标题、按钮、文案全部移除', () => {
    const { container } = renderHome();
    expect(container.textContent).toBe('');
    expect(container.querySelector('h1')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  });

  it('不再保留旧 Hero 的说明文案与 LETTER NO. 标记', () => {
    renderHome();
    expect(document.body.textContent).not.toContain('LETTER NO.');
    expect(document.body.textContent).not.toContain('把想说的话，写成一封信');
  });

  it('不提供任何「关闭动画」入口', () => {
    const { container } = renderHome();
    // 上一轮的「减少动效」按钮会把 still 写进 localStorage 并永久定格，
    // 本轮删除该能力，因此页面上不应再出现任何按钮。
    expect(container.querySelectorAll('button').length).toBe(0);
    expect(window.localStorage.getItem('yixin-motion')).toBeNull();
  });

  it('系统要求减少动态时仍然渲染 canvas（降档而不是取消）', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { container } = renderHome();
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('data-done')).toBe('false');
    expect(root.querySelector('canvas')).not.toBeNull();
  });
});
