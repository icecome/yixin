/**
 * 分页测试。
 *
 * 核心不变量：
 * 1. 分页按「行」累计，不按字数——多段落一页的实际行数不会超过可用行数；
 * 2. 所有页的字数之和等于全文（不丢字、不重字）；
 * 3. 标题独立成带，不占正文网格，paginateLetter 不再接收 hasTitle。
 *
 * 信纸几何（fitSheet / textGrid）的测试见 __tests__/paper-preset.test.ts。
 */
import { describe, expect, it } from 'vitest';

import { fitSheet, LETTER_FONT_SIZE_PX } from '../paper-preset';
import { paginateHtml, paginateLetter, paginateText } from '../paginate';

const SHEET_H = fitSheet(620, LETTER_FONT_SIZE_PX.md, 'horizontal');

describe('paginateText', () => {
  it('短文本只有一页', () => {
    const pages = paginateText('很短的一段话', 20, 10);
    expect(pages).toHaveLength(1);
    expect(pages[0].text).toBe('很短的一段话');
  });

  it('超长文本按行切页，字数不丢', () => {
    const text = '甲'.repeat(250);
    const pages = paginateText(text, 20, 5);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((p) => p.text).join('')).toBe(text);
  });

  it('优先在换行处断开', () => {
    const text = `${'甲'.repeat(80)}\n${'乙'.repeat(80)}`;
    const pages = paginateText(text, 20, 5);
    expect(pages[0].text.endsWith('\n')).toBe(true);
  });
});

describe('paginateHtml', () => {
  it('按行累计：多段落不会挤进同一页超过可用行数', () => {
    // 每段 1 行（少于每行字数），共 10 段；每页 5 行 → 应为 2 页
    const html = Array.from({ length: 10 }, (_, i) => `<p>第${i}段</p>`).join('');
    const pages = paginateHtml(html, 20, 5);
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      const blocks = page.html.split('<p>').length - 1;
      expect(blocks).toBeLessThanOrEqual(5);
    }
  });

  it('单块超页时按整页容量切段，每页都装满行', () => {
    // 200 字 / 20 字每行 = 10 行，每页 5 行 → 2 页，每页 100 字 5 行。
    // 切成一页一行会让每页只剩一行正文、下面十几行界栏全空着。
    const html = `<p>${'字'.repeat(200)}</p>`;
    const pages = paginateHtml(html, 20, 5);
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect(Array.from(page.text).length).toBeLessThanOrEqual(100);
      expect(page.html.startsWith('<p>')).toBe(true);
      expect(page.html.endsWith('</p>')).toBe(true);
    }
    expect(pages.map((p) => p.text).join('')).toBe('字'.repeat(200));
  });

  it('单块超页时保留原标签属性', () => {
    const html = `<p class="body-line" id="long-p" style="margin:0">${'字'.repeat(200)}</p>`;
    const pages = paginateHtml(html, 20, 5);
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect(page.html.startsWith('<p class="body-line" id="long-p" style="margin:0">')).toBe(true);
      expect(page.html.endsWith('</p>')).toBe(true);
    }
    expect(pages.map((p) => p.text).join('')).toBe('字'.repeat(200));
  });

  it('块的行数按 ceil(字数 / 每行字数) 计算，最少 1 行', () => {
    // 每段 25 字、每行 20 字 → 每段 2 行；每页 4 行 → 每页 2 段
    const html = Array.from({ length: 6 }, () => `<p>${'字'.repeat(25)}</p>`).join('');
    const pages = paginateHtml(html, 20, 4);
    expect(pages).toHaveLength(3);
  });
});

describe('paginateLetter', () => {
  it('正文按 sheet 的整网格分页，字数不丢', () => {
    const text = '字'.repeat(400);
    const pages = paginateLetter('', text, SHEET_H);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((p) => p.text).join('')).toBe(text);
  });

  it('HTML 与纯文本两条路径都能完整还原正文', () => {
    const html = '<p>第一段</p><p>第二段</p>';
    const text = '第一段第二段';
    const pages = paginateLetter(html, text, SHEET_H);
    expect(pages.map((p) => p.text).join('')).toBe(text);
  });
});
