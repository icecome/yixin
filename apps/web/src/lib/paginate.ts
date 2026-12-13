/**
 * 信纸分页：把正文按「行」切成一页页。
 *
 * ═══ 为什么按行、不按字数 ═══
 * 渲染时每个块级元素（段落）至少占一行：一段 3 个字也占满一行。
 * 若按「总字数 ÷ 每行字数」切页，多段落的一页会实际渲染出更多行，
 * 于是第 N 页的文字就会与背景界栏线错位——这正是之前的 bug。
 *
 * ═══ 为什么先拍平成「视觉行」再装页 ═══
 * 旧实现逐块累计行数，一段放不进当前页剩余行数就**整段推到下一页**。
 * 这会让当前页尾部空着：实测每页 8 行时，「段1 占 7 行 + 段2 占 2 行」
 * 会把段 2 整段推走，页 1 只用了 7/8 行；页尾连续留白累积起来，
 * 就是用户看到的「预览里有很多空换行」。
 *
 * 新实现分两步：
 *   1) 把每个块按每行字数切成「视觉行」，得到一个与写作视图
 *      `visualRows` 完全同构的行序列（块边界也占行，空段落占 1 行）；
 *   2) 按每页行数装页，**允许一个块跨页**——页尾剩几行就填几行，
 *      剩下的接到下一页。
 * 这样每页的行数恒定填满，且与写作视图的排版逐行对齐。
 */

import { type Sheet, textGrid } from './paper-preset';

export interface LetterPage {
  /** 该页 HTML 片段 */
  html: string;
  /** 该页纯文本，用于字数与空态判断 */
  text: string;
}

/** 转义 HTML 特殊字符。 */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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

/** 一段文字占几行。 */
function linesOf(chars: number, perLine: number): number {
  return Math.max(1, Math.ceil(chars / Math.max(1, perLine)));
}

/** 取块 outerHTML 的完整开标签（含属性）；引号内的 > 不算标签结束。 */
function openingTagOf(blockHtml: string): string {
  let quote = '';
  for (let i = 0; i < blockHtml.length; i += 1) {
    const ch = blockHtml[i];
    if (quote !== '') {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return blockHtml.slice(0, i + 1);
    }
  }
  return blockHtml;
}

/** 一个块被拍平后的一段：同一块内连续的若干视觉行。 */
interface BlockSlice {
  /** 该段来自第几个块：只有同源的相邻片段才能合并回同一个标签 */
  block: number;
  /** 该段的开标签（含属性），用于重建 HTML */
  openTag: string;
  /** 该段的闭标签 */
  closeTag: string;
  /** 该段的文本（可能是一个块的片段） */
  text: string;
  /** 该段占几行 */
  lines: number;
}

/** 把一个块拍平成若干「视觉行组」；每个组最多 perLine 字。 */
function sliceBlock(block: Element, index: number, perLine: number): BlockSlice[] {
  const blockHtml = block.outerHTML;
  const openTag = openingTagOf(blockHtml);
  const closeTag = `</${block.tagName.toLowerCase()}>`;
  const text = block.textContent ?? '';
  const chars = Array.from(text);
  // 空段落（<p><br></p>）保留 1 行，否则会与写作视图的行数对不上
  if (chars.length === 0) {
    return [{ block: index, openTag, closeTag, text: '', lines: 1 }];
  }
  const slices: BlockSlice[] = [];
  for (let i = 0; i < chars.length; i += perLine) {
    const slice = chars.slice(i, i + perLine).join('');
    slices.push({ block: index, openTag, closeTag, text: slice, lines: 1 });
  }
  return slices;
}

/**
 * 纯文本分页：按行切，尽量在换行处断开。
 *
 * @param text 正文纯文本
 * @param perLine 每行字数
 * @param linesPerPage 每页可用行数
 */
export function paginateText(text: string, perLine: number, linesPerPage: number): LetterPage[] {
  const capacity = Math.max(1, perLine * linesPerPage);
  const chars = Array.from(text);
  if (chars.length === 0) return [{ html: '', text: '' }];
  if (chars.length <= capacity) return [{ html: textToHtml(text), text }];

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

/**
 * HTML 分页：块拍平成视觉行后按页装，允许块跨页。
 *
 * @param html 正文 HTML
 * @param perLine 每行字数
 * @param linesPerPage 每页可用行数
 */
export function paginateHtml(html: string, perLine: number, linesPerPage: number): LetterPage[] {
  const plain = htmlToPlain(html);
  if (typeof DOMParser === 'undefined') {
    return [{ html, text: plain }];
  }

  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const blocks = Array.from(doc.body.children);

  // 没有块级子元素（纯行内内容）时退化为按纯文本切
  if (blocks.length === 0) {
    return paginateText(doc.body.textContent ?? '', perLine, linesPerPage);
  }

  const safePerLine = Math.max(1, perLine);
  const safeLines = Math.max(1, linesPerPage);

  // 1) 拍平：每个块切成每行 perLine 字的片段，每片段恒占 1 行
  const slices = blocks.flatMap((block, index) => sliceBlock(block, index, safePerLine));
  if (slices.length === 0) return [{ html: '', text: '' }];

  // 2) 装页：每页固定 safeLines 行，块可以跨页
  const pages: LetterPage[] = [];
  for (let i = 0; i < slices.length; i += safeLines) {
    const pageSlices = slices.slice(i, i + safeLines);
    // 同一页内相邻且同源的片段合并成一个标签，避免 <p>a</p><p>b</p> 拆散一个段落
    const htmlParts: string[] = [];
    const textParts: string[] = [];
    let runBlock = -1;
    let runOpen = '';
    let runClose = '';
    let runText = '';
    let runCount = 0;
    const flushRun = (): void => {
      if (runCount === 0) return;
      htmlParts.push(`${runOpen}${escapeHtml(runText)}${runClose}`);
      runBlock = -1;
      runOpen = '';
      runClose = '';
      runText = '';
      runCount = 0;
    };
    for (const slice of pageSlices) {
      if (runCount > 0 && slice.block !== runBlock) {
        flushRun();
      }
      runBlock = slice.block;
      runOpen = slice.openTag;
      runClose = slice.closeTag;
      runText += slice.text;
      runCount += 1;
      textParts.push(slice.text);
    }
    flushRun();
    pages.push({ html: htmlParts.join(''), text: textParts.join('') });
  }

  return pages.length > 0 ? pages : [{ html: '', text: '' }];
}

/**
 * 按内容形态自动选择分页方式。
 *
 * 标题独立成带，不占正文网格，因此这里不再需要 hasTitle：
 * 可用行数就是 sheet.lines。
 *
 * @param sheet 信纸规格（决定每行字数与行数）
 */
export function paginateLetter(
  contentHtml: string,
  contentText: string,
  sheet: Sheet,
): LetterPage[] {
  const grid = textGrid(sheet);
  const perLine = Math.max(1, sheet.perLine);
  const lines = Math.max(1, grid.lines);
  return contentHtml.trim().length > 0
    ? paginateHtml(contentHtml, perLine, lines)
    : paginateText(contentText, perLine, lines);
}

