/**
 * 信纸分页：把正文按「行」切成一页页。
 *
 * ═══ 为什么按行、不按字数 ═══
 * 渲染时每个块级元素（段落）至少占一行：一段 3 个字也占满一行。
 * 若按「总字数 ÷ 每行字数」切页，多段落的一页会实际渲染出更多行，
 * 于是第 N 页的文字就会与背景界栏线错位——这正是之前的 bug。
 *
 * 这里改为逐块累计行数：
 *   块的行数 = ceil(块字数 / 每行字数)，最少 1 行
 *   页的行数 = 该页所有块的行数之和，不得超过可用行数
 * 与浏览器实际排版一致，因此每页文字永远落在界栏线以内。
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
 * HTML 分页：逐块累计行数，超过可用行数就开新页。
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

  const pages: LetterPage[] = [];
  let currentHtml: string[] = [];
  let currentText: string[] = [];
  let currentLines = 0;

  const flush = (): void => {
    if (currentHtml.length === 0) return;
    pages.push({ html: currentHtml.join(''), text: currentText.join('') });
    currentHtml = [];
    currentText = [];
    currentLines = 0;
  };

  for (const block of blocks) {
    const blockHtml = block.outerHTML;
    const blockText = block.textContent ?? '';
    const blockChars = Array.from(blockText).length;
    const blockLines = linesOf(blockChars, perLine);

    // 单块超过整页：按「整页容量」切段，每段占满一页的行数，保留原标签属性
    if (blockLines > linesPerPage) {
      flush();
      const openTag = openingTagOf(blockHtml);
      const closeTag = `</${block.tagName.toLowerCase()}>`;
      const chars = Array.from(blockText);
      // 一段 = 一整页的字数。切成一页一行会让每页只剩一行正文，
      // 下面十几行界栏全空着——预览页「满页空白」就是这么来的。
      const capacity = Math.max(1, perLine * linesPerPage);
      for (let i = 0; i < chars.length; i += capacity) {
        const slice = chars.slice(i, i + capacity).join('');
        pages.push({ html: `${openTag}${escapeHtml(slice)}${closeTag}`, text: slice });
      }
      continue;
    }

    // 当前页放不下这一块：先收页
    if (currentLines + blockLines > linesPerPage) flush();

    currentHtml.push(blockHtml);
    currentText.push(blockText);
    currentLines += blockLines;
  }
  flush();

  return pages.length > 0 ? pages : [{ html: '', text: '' }];
}

/**
 * 按内容形态自动选择分页方式。
 *
 * @param sheet 信纸规格（决定每行字数与行数）
 * @param hasTitle 首页是否有标题（标题占一行）
 */
export function paginateLetter(
  contentHtml: string,
  contentText: string,
  sheet: Sheet,
  hasTitle: boolean,
): LetterPage[] {
  const grid = textGrid(sheet, hasTitle);
  const perLine = Math.max(1, sheet.perLine);
  const lines = Math.max(1, grid.lines);
  return contentHtml.trim().length > 0
    ? paginateHtml(contentHtml, perLine, lines)
    : paginateText(contentText, perLine, lines);
}

