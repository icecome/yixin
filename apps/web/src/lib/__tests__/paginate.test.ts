/**
 * 分页与纸张规格测试。
 *
 * 核心不变量：
 * 1. 所有页的字数之和等于全文（不丢字、不重字）；
 * 2. 行数是纸张固有属性，不随字号变；
 * 3. 字号越大，每行字数越少，单页容量越小；
 * 4. 竖排容量小于横排（窄纸）。
 */
import { describe, expect, it } from 'vitest';

import {
  LETTER_FONT_SIZE_PX,
  PAPER_PRESETS,
  PAPER_SIZE,
  contentBox,
  getPaper,
  linePitch,
} from '../paper-preset';
import { charsPerPage, pageGrid, paginateHtml, paginateLetter, paginateText, titleLines } from '../paginate';

const RED8 = getPaper('red-8');
const BLACK10 = getPaper('black-10');

describe('paper-preset', () => {
  it('八行笺与十行笺行数正确', () => {
    expect(RED8.cols).toBe(8);
    expect(BLACK10.cols).toBe(10);
  });

  it('内容区 = 纸张减去内边距', () => {
    const box = contentBox('horizontal');
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
  });

  it('行距由纸张行数决定，与字号无关', () => {
    const pitchH = linePitch(RED8, 'horizontal');
    const pitchV = linePitch(RED8, 'vertical');
    expect(pitchH).toBeGreaterThan(0);
    expect(pitchV).toBeGreaterThan(0);
    // 十行笺行数更多，行距更小
    expect(linePitch(BLACK10, 'horizontal')).toBeLessThan(pitchH);
  });

  it('预设列表完整：红/黑 × 八行/十行 + 双线 + 空白', () => {
    expect(PAPER_PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(PAPER_PRESETS.filter((p) => p.cols === 8).length).toBeGreaterThan(0);
    expect(PAPER_PRESETS.filter((p) => p.cols === 10).length).toBeGreaterThan(0);
    expect(PAPER_PRESETS.filter((p) => p.frame === 'double').length).toBeGreaterThan(0);
    expect(PAPER_PRESETS.filter((p) => p.hideLines === true).length).toBeGreaterThan(0);
  });
});

describe('charsPerPage', () => {
  it('字号越大，单页容量越小', () => {
    const small = charsPerPage(RED8, LETTER_FONT_SIZE_PX.sm, 'horizontal');
    const medium = charsPerPage(RED8, LETTER_FONT_SIZE_PX.md, 'horizontal');
    const large = charsPerPage(RED8, LETTER_FONT_SIZE_PX.lg, 'horizontal');
    expect(small).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(large);
  });

  it('十行笺容量大于八行笺（同样字号）', () => {
    const eight = charsPerPage(RED8, LETTER_FONT_SIZE_PX.md, 'horizontal');
    const ten = charsPerPage(BLACK10, LETTER_FONT_SIZE_PX.md, 'horizontal');
    expect(ten).toBeGreaterThan(eight);
  });

  it('横排容量大于竖排：横放的信纸能写更多字', () => {
    // 物理事实：A5 横放（795×560）比竖放（480×680）面积大，
    // 所以同样字号下横排一页装得更多。切换版式页数会变，这是预期行为。
    for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
      expect(charsPerPage(RED8, size, 'horizontal')).toBeGreaterThan(
        charsPerPage(RED8, size, 'vertical'),
      );
    }
  });

  it('竖排纸张与横排等高：切换版式时纸张不跳', () => {
    // 高度统一 560 是刻意的：切换版式时纸张高度不变，视线不用重新适应。
    // 容量差异来自宽度（795 vs 480），这是物理事实。
    expect(PAPER_SIZE.vertical.height).toBe(PAPER_SIZE.horizontal.height);
  });
});

describe('pageGrid', () => {
  it('行数等于纸张行数，不随字号变', () => {
    for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
      expect(pageGrid(RED8, size, 'horizontal').lines).toBe(RED8.cols);
      expect(pageGrid(RED8, size, 'vertical').lines).toBe(RED8.cols);
    }
  });

  it('行列乘积等于单页容量', () => {
    for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
      for (const layout of ['horizontal', 'vertical'] as const) {
        const grid = pageGrid(RED8, size, layout);
        expect(grid.perLine * grid.lines).toBe(charsPerPage(RED8, size, layout));
      }
    }
  });
});

describe('titleLines', () => {
  it('标题字号越大，占用行数越多', () => {
    const small = titleLines(26, 17);
    const medium = titleLines(30, 19);
    const large = titleLines(34, 22);
    expect(small).toBeGreaterThanOrEqual(1);
    expect(medium).toBeGreaterThanOrEqual(small);
    expect(large).toBeGreaterThanOrEqual(medium);
  });
});

describe('paginateText', () => {
  it('短文本只有一页', () => {
    const pages = paginateText('很短的一段话', 100);
    expect(pages).toHaveLength(1);
    expect(pages[0].text).toBe('很短的一段话');
  });

  it('长文本分多页且不丢字', () => {
    const text = '字'.repeat(500);
    const pages = paginateText(text, 100);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((p) => p.text).join('')).toBe(text);
  });

  it('每页字数不超过容量', () => {
    const text = '字'.repeat(500);
    const pages = paginateText(text, 100);
    for (const page of pages) {
      expect(Array.from(page.text).length).toBeLessThanOrEqual(100);
    }
  });

  it('优先在换行处断开', () => {
    const NL = String.fromCharCode(10);
    const text = '甲'.repeat(60) + NL + '乙'.repeat(60);
    const pages = paginateText(text, 80);
    expect(pages.length).toBe(2);
    expect(pages[0].text).toBe('甲'.repeat(60) + NL);
  });

  it('空文本返回一页空内容', () => {
    const pages = paginateText('', 100);
    expect(pages).toHaveLength(1);
    expect(pages[0].text).toBe('');
  });
});

describe('paginateHtml', () => {
  it('按块级元素分页，不破坏标签', () => {
    const html = Array.from({ length: 20 }, (_, i) => `<p>${'字'.repeat(30)}${i}</p>`).join('');
    const pages = paginateHtml(html, 100);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      const opens = (page.html.match(/<p>/g) ?? []).length;
      const closes = (page.html.match(/<\/p>/g) ?? []).length;
      expect(opens).toBe(closes);
    }
  });

  it('单块超页时独占一页', () => {
    const html = `<p>${'字'.repeat(300)}</p><p>短</p>`;
    const pages = paginateHtml(html, 100);
    expect(pages.length).toBe(2);
    expect(pages[0].text.length).toBe(300);
    expect(pages[1].text).toBe('短');
  });

  it('无块级元素时退化为按字符切', () => {
    const pages = paginateHtml('纯文本无标签'.repeat(50), 100);
    expect(pages.length).toBeGreaterThan(1);
  });
});

describe('paginateLetter', () => {
  it('有 HTML 时走 HTML 分页', () => {
    const pages = paginateLetter('<p>甲</p><p>乙</p>', '甲乙', 100);
    expect(pages).toHaveLength(1);
    expect(pages[0].html).toContain('<p>甲</p>');
  });

  it('无 HTML 时走纯文本分页', () => {
    const NL = String.fromCharCode(10);
    const pages = paginateLetter('', '甲' + NL + '乙', 100);
    expect(pages).toHaveLength(1);
    expect(pages[0].html).toContain('<p>甲</p>');
  });

  it('首页扣除后仍不丢字', () => {
    const text = '字'.repeat(300);
    const pages = paginateLetter('', text, 100, 40);
    expect(pages.map((p) => p.text).join('')).toBe(text);
    expect(Array.from(pages[0].text).length).toBeLessThanOrEqual(60);
  });

  it('扣除为 0 时行为不变', () => {
    const text = '字'.repeat(300);
    expect(paginateLetter('', text, 100, 0).length).toBe(paginateLetter('', text, 100).length);
  });
});
