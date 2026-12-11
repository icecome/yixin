/**
 * 分页与信纸规格测试。
 *
 * 核心不变量：
 * 1. 纸面比例恒为 1 : √2（A4 / A5 / B5 竖放共用同一比例）；
 * 2. 横排：纸高 = 上下留白 + 行数 × 行距；竖排：纸宽 = 左右留白 + 列数 × 列宽。
 *    整除是界栏不残缺的前提（否则最后一行/列会没有背景线）；
 * 3. 分页按「行」累计，不按字数——多段落一页的实际行数不会超过可用行数；
 * 4. 所有页的字数之和等于全文（不丢字、不重字）。
 */
import { describe, expect, it } from 'vitest';

import {
  CONTENT_PADDING,
  fitSheet,
  FRAME_WIDTH,
  LETTER_FONT_SIZE_PX,
  PAPER_ASPECT,
  PAPER_PRESETS,
  textGrid,
} from '../paper-preset';
import { paginateHtml, paginateLetter, paginateText } from '../paginate';

const SHEET_H = fitSheet(620, LETTER_FONT_SIZE_PX.md, 'horizontal');

describe('paper-preset', () => {
  it('纸面比例是 1 : √2（A4/A5/B5 竖放通用）', () => {
    expect(PAPER_ASPECT).toBeCloseTo(1 / Math.SQRT2, 4);
    expect(SHEET_H.width / SHEET_H.height).toBeGreaterThan(0.6);
    expect(SHEET_H.width / SHEET_H.height).toBeLessThan(0.8);
  });

  it('纸张尺寸与字号无关：切换字号纸面纹丝不动', () => {
    for (const layout of ['horizontal', 'vertical'] as const) {
      const sheets = Object.values(LETTER_FONT_SIZE_PX).map((size) =>
        fitSheet(600, size, layout),
      );
      const [first] = sheets;
      for (const sheet of sheets) {
        expect(sheet.width).toBe(first.width);
        expect(sheet.height).toBe(first.height);
      }
    }
  });

  it('行距跟着字号走：字号越大行距越大、行数越少', () => {
    const sheets = Object.values(LETTER_FONT_SIZE_PX).map((size) =>
      fitSheet(600, size, 'horizontal'),
    );
    for (let i = 1; i < sheets.length; i += 1) {
      expect(sheets[i].pitch).toBeGreaterThan(sheets[i - 1].pitch);
      expect(sheets[i].lines).toBeLessThan(sheets[i - 1].lines);
    }
  });

  it('界栏精确填满框内：取整余量全部并入两端留白，末行与前面各行等高', () => {
    for (const layout of ['horizontal', 'vertical'] as const) {
      for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
        const sheet = fitSheet(600, size, layout);
        const vertical = layout === 'vertical';
        const extent = sheet.lines * sheet.pitch;
        // 框内尺寸 = 纸面 − 两端内缩 − 框线 × 2 − 内衬 × 2
        const box = vertical
          ? sheet.width -
            sheet.frameInsetLeft -
            sheet.frameInsetRight -
            FRAME_WIDTH * 2 -
            CONTENT_PADDING * 2
          : sheet.height -
            sheet.frameInsetTop -
            sheet.frameInsetBottom -
            FRAME_WIDTH * 2 -
            CONTENT_PADDING * 2;
        // 余量不再留在框内：否则末行会比前面各行高出不足一行的量，
        // 界栏末线与底框之间会多出一条窄带。
        expect(extent).toBe(box);
      }
    }
  });

  it('每格等宽等高：行距与字步进都是整数', () => {
    for (const layout of ['horizontal', 'vertical'] as const) {
      for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
        const sheet = fitSheet(600, size, layout);
        expect(Number.isInteger(sheet.pitch)).toBe(true);
        expect(Number.isInteger(sheet.charStep)).toBe(true);
        // 行距仍是 4 的倍数，各 DPR 下线宽一致
        expect(sheet.pitch % 4).toBe(0);
      }
    }
  });

  it('框线内缩左右对称、上下宽于左右、下宽于上（信笺版心惯例）', () => {
    for (const layout of ['horizontal', 'vertical'] as const) {
      for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
        const sheet = fitSheet(600, size, layout);
        const { frameInsetTop: top, frameInsetBottom: bottom, frameInsetLeft: left, frameInsetRight: right } =
          sheet;
        // 左右目标值相同 → 水平方向居中；取整余量对半分，最多差 1px
        expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
        // 上下目标值都宽于左右。实际值会带上本轴的取整余量，
        // 竖排的横轴格距是列宽（最大 44px），余量最多把左右抬高一格，
        // 所以判据放宽一个格距，而不是要求严格大小。
        const slack = Math.max(sheet.pitch, sheet.charStep);
        expect(top + slack).toBeGreaterThan(left);
        expect(bottom + slack).toBeGreaterThan(left);
        // 地脚宽于天头：下沿留白比上沿多
        expect(bottom).toBeGreaterThan(top);
        // 正文区正好等于框内：纸面 − 四边内缩 − 框线 − 内衬
        expect(sheet.width - left - right - FRAME_WIDTH * 2 - CONTENT_PADDING * 2).toBe(
          sheet.inkWidth,
        );
        expect(sheet.height - top - bottom - FRAME_WIDTH * 2 - CONTENT_PADDING * 2).toBe(
          sheet.inkHeight,
        );
      }
    }
  });

  it('留白以纸高为基准：同一纸高下六组合的内缩差异不足一个行距', () => {
    // 内缩不再与字号完全无关：取整余量并入两端留白，而余量取决于格距。
    // 但波动幅度必须小于一行，否则切换字号时纸面会明显跳动。
    for (const target of [600, 738, 981]) {
      const sheets = new Set<string>();
      const collected: ReturnType<typeof fitSheet>[] = [];
      for (const layout of ['horizontal', 'vertical'] as const) {
        for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
          const sheet = fitSheet(target, size, layout);
          sheets.add(String(sheet.height));
          collected.push(sheet);
        }
      }
      // 纸高与字号无关
      expect(sheets.size).toBe(1);
      const base = collected[0];
      for (const sheet of collected) {
        for (const key of ['frameInsetTop', 'frameInsetBottom', 'frameInsetLeft', 'frameInsetRight'] as const) {
          expect(Math.abs(sheet[key] - base[key])).toBeLessThan(sheet.pitch);
        }
      }
    }
  });

  it('界栏间距与字号绑定，并取整到 4 的倍数（各 DPR 下线宽一致）', () => {
    for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
      const sheet = fitSheet(600, size, 'horizontal');
      const raw = Math.round(size * 1.9);
      const expected = Math.max(4, Math.round(raw / 4) * 4);
      expect(sheet.pitch).toBe(expected);
      for (const dpr of [1, 1.25, 1.5, 2]) {
        expect(Number.isInteger(sheet.pitch * dpr)).toBe(true);
      }
    }
  });

  it('正文区正好等于格子总量：横排按行高、竖排按列宽', () => {
    for (const size of Object.values(LETTER_FONT_SIZE_PX)) {
      const h = fitSheet(600, size, 'horizontal');
      // 横排：宽 = 每行字数 × 字步进，高 = 行数 × 行距
      expect(h.inkWidth).toBe(h.perLine * h.charStep);
      expect(h.inkHeight).toBe(h.lines * h.pitch);

      const v = fitSheet(600, size, 'vertical');
      // 竖排：宽 = 列数 × 列宽，高 = 每列字数 × 字步进
      expect(v.inkWidth).toBe(v.lines * v.pitch);
      expect(v.inkHeight).toBe(v.perLine * v.charStep);
    }
  });

  it('textGrid：有标题时少一行', () => {
    const withoutTitle = textGrid(SHEET_H, false);
    const withTitle = textGrid(SHEET_H, true);
    expect(withTitle.lines).toBe(withoutTitle.lines - 1);
    expect(withTitle.capacity).toBe(withTitle.lines * SHEET_H.perLine);
  });
});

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
  it('有标题时首页容量少一行，但字数不丢', () => {
    const text = '字'.repeat(400);
    const withTitle = paginateLetter('', text, SHEET_H, true);
    const withoutTitle = paginateLetter('', text, SHEET_H, false);
    expect(withTitle.length).toBeGreaterThanOrEqual(withoutTitle.length);
    expect(withTitle.map((p) => p.text).join('')).toBe(text);
  });

  it('HTML 与纯文本两条路径都能完整还原正文', () => {
    const html = '<p>第一段</p><p>第二段</p>';
    const text = '第一段第二段';
    const pages = paginateLetter(html, text, SHEET_H, false);
    expect(pages.map((p) => p.text).join('')).toBe(text);
  });
});
