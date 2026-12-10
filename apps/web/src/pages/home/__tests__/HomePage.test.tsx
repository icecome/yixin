/**
 * HomePage 结构测试。
 *
 * 重点验证「下方卡片网格已删除」这一决策：页面只应保留 hero + accountHint
 * 两个区块，且 hero 内只有一组主次按钮。
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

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

describe('HomePage 结构', () => {
  it('页面只有两个区块：hero 与账号提示', () => {
    const { container } = renderHome();
    // 独立渲染 HomePage 时没有 AppShell 的 main，取根节点
    const root = container.firstElementChild as HTMLElement;
    const children = Array.from(root.children);
    expect(children.length).toBe(2);
    expect(children[0].tagName).toBe('SECTION');
    expect(children[1].tagName).toBe('P');
  });

  it('不存在下方卡片网格（主要操作）', () => {
    renderHome();
    expect(document.querySelector('[aria-label="主要操作"]')).toBeNull();
  });

  it('写一封信只有一个入口', () => {
    renderHome();
    const links = screen.getAllByRole('link', { name: '写一封信' });
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('/compose');
  });

  it('凭编号查信只有一个入口', () => {
    renderHome();
    const links = screen.getAllByRole('link', { name: '凭编号查信' });
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('/find');
  });

  it('保留 LETTER NO. 品牌标记', () => {
    renderHome();
    expect(screen.getByText('LETTER NO.')).toBeDefined();
    expect(screen.getByText('YX-YYYYMMDD-XXXX')).toBeDefined();
  });
});
