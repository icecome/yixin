/**
 * 信纸分页：把正文按纸张容量切成一页页。
 *
 * 容量由纸张规格决定（见 lib/paper-preset.ts）：
 *   单页容量 = (内容区尺寸 / 字号) × 纸张行数
 *
 * 纸张行数是固定属性（八行笺 = 8 行），字号只影响每行装多少字。
 *
 * 切页策略：优先在块级元素边界断开，保证不破坏 HTML 结构；
 * 单个块（如超长段落）本身就超过一页时独占一页并允许溢出，
 * 因为强行按字符切开会破坏标签闭合。
 */

import {
  type PaperPreset,
  capacityOf,
  charsPerLine,
} from './paper-preset';

export interface LetterPage {
  /** 该页 HTML 片段 */
  html: string;
  /** 该页纯文本，用于字数与空态判断 */
  text: string;
}

/** 正文行高倍数，与 --line-height-letter 保持一致。 */
export const LETTER_LINE_HEIGHT = 1.9;

/**
 * 单页容量（字符数）。
 *
 * 由纸张行数与字号共同决定：
 *   每行字数 = 内容区尺寸 / 字号
 *   单页容量 = 每行字数 × 纸张行数
 *
 * 注意：行数是纸张固有属性（八行笺就是 8 行），不随字号变。
 * 这是真实信纸的行为——行距由纸决定，字写多大是书写者的事。
 */
export function charsPerPage(
  preset: PaperPreset,
  fontSizePx: number,
  layout: 'horizontal' | 'vertical' = 'horizontal',
): number {
  return capacityOf(preset, fontSizePx, layout);
}

/** 单页的行列数：perLine = 每行字数，lines = 行数。 */
export function pageGrid(
  preset: PaperPreset,
  fontSizePx: number,
  layout: 'horizontal' | 'vertical' = 'horizontal',
): { perLine: number; lines: number } {
  return {
    perLine: charsPerLine(preset, fontSizePx, layout),
    lines: preset.cols,
  };
}

/** 转义 HTML 特殊字符。 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 纯文本 → 段落 HTML。 */
function textToHtml(text: string): string {
  return text
    .split('\n')
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
}

/** 去掉标签取纯文本，用于统计。 */
function htmlToPlain(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]*>/g, '');
  }
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.textContent ?? '';
}

/** 纯文本分页：按字符数切，尽量在换行处断开。 */
export function paginateText(text: string, capacity: number): LetterPage[] {
  const chars = Array.from(text);
  if (chars.length === 0) return [{ html: '', text: '' }];
  if (capacity <= 0 || chars.length <= capacity) {
    return [{ html: textToHtml(text), text }];
  }

  const pages: LetterPage[] = [];
  let cursor = 0;
  while (cursor < chars.length) {
    let end = Math.min(cursor + capacity, chars.length);
    if (end < chars.length) {
      // 只在后 40% 区间内找换行，避免切出过短的页
      const window = chars.slice(cursor, end);
      const floor = Math.floor(window.length * 0.6);
      for (let i = window.length - 1; i >= floor; i -= 1) {
        if (window[i] === '\n') {
          end = cursor + i + 1;
          break;
        }
      }
    }
    const slice = chars.slice(cursor, end).join('');
    pages.push({ html: textToHtml(slice), text: slice });
    cursor = end;
  }
  return pages;
}

/** HTML 分页：按顶层块级元素累积，超过容量则开新页。 */
export function paginateHtml(html: string, capacity: number): LetterPage[] {
  const plain = htmlToPlain(html);
  if (capacity <= 0 || typeof DOMParser === 'undefined') {
    return [{ html, text: plain }];
  }

  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const blocks = Array.from(doc.body.children);

  // 没有块级子元素（纯行内内容）时退化为按字符切
  if (blocks.length === 0) {
    return paginateText(doc.body.textContent ?? '', capacity);
  }

  const pages: LetterPage[] = [];
  let currentHtml: string[] = [];
  let currentText: string[] = [];
  let currentChars = 0;

  const flush = (): void => {
    if (currentHtml.length === 0) return;
    pages.push({ html: currentHtml.join(''), text: currentText.join('') });
    currentHtml = [];
    currentText = [];
    currentChars = 0;
  };

  for (const block of blocks) {
    const blockHtml = block.outerHTML;
    const blockText = block.textContent ?? '';
    const blockChars = Array.from(blockText).length;

    // 单块超页：独占一页，允许溢出（拆标签会破坏结构）
    if (blockChars > capacity) {
      flush();
      pages.push({ html: blockHtml, text: blockText });
      continue;
    }

    if (currentChars + blockChars > capacity) flush();
    currentHtml.push(blockHtml);
    currentText.push(blockText);
    currentChars += blockChars;
  }
  flush();

  return pages.length > 0 ? pages : [{ html: '', text: '' }];
}

/**
 * 标题占用的正文行数。
 *
 * 第一页有标题时，标题块（字号 × 1.4 行高 + 下边距）会挤掉正文的行数。
 * 换算成「正文行」后从首页容量里扣除，否则首页会溢出。
 */
export function titleLines(
  titleFontSizePx: number,
  bodyFontSizePx: number,
  lineHeightRatio = LETTER_LINE_HEIGHT,
): number {
  const titleBlockPx = titleFontSizePx * 1.4 + 16; // 1.4 = --line-height-snug，16 = --space-4
  const bodyLinePx = bodyFontSizePx * lineHeightRatio;
  return Math.ceil(titleBlockPx / bodyLinePx);
}

/** 按内容形态自动选择分页方式。 */
export function paginateLetter(
  contentHtml: string,
  contentText: string,
  capacity: number,
  /** 首页扣除的字符数（有标题时传 titleLines × 每行字数） */
  firstPageDeduction = 0,
): LetterPage[] {
  if (firstPageDeduction <= 0) {
    return contentHtml.trim().length > 0
      ? paginateHtml(contentHtml, capacity)
      : paginateText(contentText, capacity);
  }

  // 首页容量扣除标题占用，其余页用完整容量
  const firstCapacity = Math.max(1, capacity - firstPageDeduction);
  const paginate = contentHtml.trim().length > 0 ? paginateHtml : paginateText;
  const source = contentHtml.trim().length > 0 ? contentHtml : contentText;

  const firstPages = paginate(source, firstCapacity);
  if (firstPages.length <= 1) return firstPages;

  // 第一页切出来后，剩余内容用完整容量重新切
  const first = firstPages[0];
  const consumed = Array.from(first.text).length;
  const allChars = Array.from(source);
  const rest = allChars.slice(consumed).join('');
  const restPages = paginate(rest, capacity);
  return [first, ...restPages];
}
