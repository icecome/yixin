/**
 * 正文分块工具（纯函数，零 IO）。
 *
 * 为什么分段：SQLite 单行 TEXT 无硬上限，但单行过大会拖慢全表扫描。
 * 分块后单行体积可控，且未来迁移 PostgreSQL 时行大小仍合理。
 *
 * 切分策略：
 * 1. 优先在块级标签闭合处切（`</p>` `</blockquote>` `</li>` `</h1>`-`</h3>`），
 *    避免切断 `<strong>abc</strong>` 这类行内标签，拼接时直接 concat 即可；
 * 2. 无块级边界且仍超限时，按字符硬切（保底，可能产生跨块的标签）；
 * 3. HTML 与纯文本分别切分，块数可能不一致，以 HTML 块数为准。
 *
 * 重要约束（供后续做分段加载 / 虚拟滚动时参考）：
 * 硬切路径下，单块内部的标签可能不平衡（例如块 0 只有 `<p>` 没有 `</p>`）。
 * 拼接后是完整合法的 HTML，但**单块不能独立渲染**——浏览器会把后续内容
 * 吞进未闭合标签。需要单块渲染时，必须改用「按块级元素整体切分」的策略。
 */

/** 单块上限（纯文本字符数）。 */
export const CHUNK_MAX_CHARS = 20000;

/** 块级标签闭合（切分点候选）。 */
const BLOCK_CLOSERS = ['</p>', '</blockquote>', '</li>', '</h1>', '</h2>', '</h3>'];

/** 估算 HTML 的纯文本长度（去标签后）。仅用于判断是否超限。 */
export function estimateTextLength(html: string): number {
  return html
    .replace(/<br\s*\/?>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim().length;
}

/**
 * 按块级标签边界切分 HTML。
 *
 * 单趟扫描：累计纯文本长度，越过上限时回退到最近的块级闭合点切开。
 * 若当前区间内没有块级闭合点，则按字符硬切。
 *
 * @param html 已清洗的 HTML
 * @param maxChars 单块纯文本上限
 * @returns HTML 块数组；长度为 1 表示无需分块
 */
export function splitHtmlIntoChunks(html: string, maxChars: number = CHUNK_MAX_CHARS): string[] {
  if (html.length === 0) return [];
  if (estimateTextLength(html) <= maxChars) return [html];

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < html.length) {
    let textCount = 0;
    let scan = cursor;
    let lastCloserEnd = -1;

    while (scan < html.length) {
      // 命中块级闭合：记录候选切分点
      const closer = BLOCK_CLOSERS.find((c) => html.startsWith(c, scan));
      if (closer !== undefined) {
        lastCloserEnd = scan + closer.length;
      }

      // 跳过标签，只累计纯文本
      if (html[scan] === '<') {
        const tagEnd = html.indexOf('>', scan);
        if (tagEnd === -1) {
          // 残缺标签：剩余部分整体作为最后一块
          scan = html.length;
          break;
        }
        scan = tagEnd + 1;
        continue;
      }

      textCount += 1;
      scan += 1;

      if (textCount >= maxChars) break;
    }

    // 优先在块级边界切；否则在当前位置切
    const cut = lastCloserEnd > cursor ? lastCloserEnd : scan;
    chunks.push(html.slice(cursor, cut));
    cursor = cut;
  }

  return chunks;
}

/**
 * 按换行切分纯文本。
 *
 * @param text 纯文本
 * @param maxChars 单块上限
 * @returns 文本块数组
 */
export function splitTextIntoChunks(text: string, maxChars: number = CHUNK_MAX_CHARS): string[] {
  if (text.length === 0) return [];
  if (text.length <= maxChars) return [text];

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let cut = Math.min(text.length, cursor + maxChars);
    if (cut < text.length) {
      const newline = text.lastIndexOf('\n', cut);
      if (newline > cursor) cut = newline + 1;
    }
    chunks.push(text.slice(cursor, cut));
    cursor = cut;
  }

  return chunks;
}
