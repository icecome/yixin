/**
 * QuoteBlock 单测：F-07 要求「引用默认折叠」。
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { QuoteBlock } from '../QuoteBlock';

describe('QuoteBlock', () => {
  it('默认折叠：details 不带 open，引用正文不可见', () => {
    const { container } = render(
      <QuoteBlock excerpt={'> 第一行\n> 第二行'} sourceLetterId="l_src" subject="原信题目" />,
    );

    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details?.hasAttribute('open')).toBe(false);
    expect(screen.getByText(/引用《原信题目》/)).toBeTruthy();
    // jsdom 不实现 details 的可见性裁剪，因此以 open 属性作为折叠语义的断言。
    expect(details?.open).toBe(false);
  });

  it('点击摘要后展开', async () => {
    const user = userEvent.setup();
    const { container } = render(<QuoteBlock excerpt={'> 只此一行'} sourceLetterId={null} />);

    const summary = container.querySelector('summary');
    expect(summary).not.toBeNull();
    await user.click(summary as HTMLElement);

    expect(container.querySelector('details')?.hasAttribute('open')).toBe(true);
    expect(screen.getByText('只此一行')).toBeTruthy();
  });

  it('没有源信 id 时不渲染"查看原信"', () => {
    render(<QuoteBlock excerpt={'> 内容'} />);
    expect(screen.queryByText('查看原信')).toBeNull();
  });
});
