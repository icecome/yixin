/**
 * LetterPaper：标题已从纸面移除，双线框改为「外粗框 + 内细框接界栏」。
 *
 * jsdom 不计算 CSS 布局，因此纸面结构用 DOM 断言，框线分层与界栏范围
 * 直接读取样式源文件断言（与 GridEditor.test.tsx 的做法一致）。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../features/letter-font/use-sheet-size', async () => {
  const { fitSheet } = await import('../../../lib/paper-preset');
  return {
    useSheetSize: () => ({
      sheet: { ...fitSheet(620, 19, 'horizontal', 19), verticalLetterSpacing: 0 },
      slotRef: { current: null },
    }),
  };
});

vi.mock('../../../features/letter-font/use-char-advance', () => ({
  useCharAdvance: () => 19,
}));

import { LetterPaper } from '../LetterPaper';

function renderPaper(contentText = '正文', paperId = 'cinnabar-double') {
  return render(
    <LetterPaper
      contentHtml=""
      contentText={contentText}
      signature={null}
      createdAt="2026-01-01T00:00:00.000Z"
      toEmail="to@example.com"
      letterSize={19}
      letterLayout="horizontal"
      paperId={paperId}
    />,
  );
}

const css = readFileSync(resolve(process.cwd(), 'src/components/LetterPaper/LetterPaper.module.css'), 'utf8');

describe('LetterPaper · 纸面不渲染标题', () => {
  it('标题元素与标题输入都不存在', () => {
    const { container } = renderPaper();

    expect(container.querySelector('article h2')).toBeNull();
    expect(container.querySelector('[class*="title"]')).toBeNull();
    expect(document.getElementById('letter-title')).toBeNull();
  });

  it('翻到第 2 页后仍无标题元素，且下发了竖排字距补偿变量', () => {
    const { container } = renderPaper('字'.repeat(1200));
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));

    const paper = container.querySelector('article') as HTMLElement;
    expect(paper.querySelector('h2')).toBeNull();
    expect(paper.style.getPropertyValue('--vertical-letter-spacing')).toBe('0px');
  });

  it('样式里没有 --title-band，界栏起点不再加标题带', () => {
    expect(css).not.toContain('--title-band');
    expect(css).toContain('background-size: 100% var(--rule-extent)');
  });

  it('竖排正文消费与写作视图相同的字距补偿变量', () => {
    const verticalBody = css.match(
      /:global\(html\[data-letter-layout='vertical'\]\) \.body\s*\{([\s\S]*?)\}/,
    );
    expect(verticalBody).not.toBeNull();
    expect(verticalBody?.[1]).toContain('letter-spacing: var(--letter-spacing, 0)');
    expect(verticalBody?.[1]).toContain(
      'padding: calc(var(--edge-pad, 0px) + var(--cell-lead, 0px)) 0',
    );
  });
});

describe('LetterPaper · 双线框分层', () => {
  it('外粗框只画在 ::before，不再用 inset box-shadow 画双线', () => {
    expect(css).toContain('inset: var(--frame-inset)');
    expect(css).toContain('border: var(--frame-width) solid var(--rule-color)');
    expect(css).not.toContain('inset 0 0 0 3px var(--sheet-bg)');
    expect(css).not.toContain('inset 0 0 0 4.5px var(--rule-color)');
  });

  it('双线框的内细框在 ::after 上，留 6px 纸色间隙', () => {
    const { container } = renderPaper();
    const paper = container.querySelector('article') as HTMLElement;
    expect(paper.getAttribute('data-frame')).toBe('double');

    expect(css).toContain(".paper[data-frame='double']::after");
    expect(css).toContain('inset: calc(var(--frame-inset) + var(--frame-width) + var(--frame-gap))');
    // 内框取整数 1px：DPR=1 下 1.5px 会被舍入成 1px，造成界栏末线与内框错位多一条线
    expect(css).toContain('border: var(--frame-inner) solid var(--rule-color)');
    expect(css).toContain('background-clip: border-box');
  });
});
