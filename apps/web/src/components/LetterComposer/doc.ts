/**
 * 信件正文的文档模型。
 *
 * 为什么不用 contenteditable + execCommand：
 * - execCommand 已被标记废弃，各浏览器产出的 HTML 不一致（Chrome 给 <div>、Firefox 给 <br>），
 *   落库前的白名单清洗会把用户看到的格式删掉一部分；
 * - contenteditable 的撤销栈由浏览器托管，切换视图重建 DOM 就会丢；
 * - 分页要求「第 N 行落在第 N 条界栏里」，正文排版必须是确定的，不能交给浏览器自动换行。
 *
 * 本模型把正文拆成三层：
 * - text   纯文本，行与行之间用 \n 连接，是唯一真值；
 * - marks  行内格式（加粗 / 斜体 / 下划线），用 [start, end) 绝对区间表示；
 * - blocks 每个物理行的块类型（正文 / 无序列表 / 有序列表 / 引用），长度恒等于 text 的行数。
 *
 * 三层都不含 DOM 与 React 依赖（只有 fromHtml 用到 document），因此可以单测。
 */

/** 行内格式种类。 */
export type MarkType = 'bold' | 'italic' | 'underline';

/** 行内格式区间（半开区间）。 */
export interface Mark {
  start: number;
  end: number;
  type: MarkType;
}

/** 链接区间（半开区间）。 */
export interface LinkRange {
  start: number;
  end: number;
  href: string;
}

/** 块类型：一个物理行一个块。 */
export type BlockType = 'p' | 'ul' | 'ol' | 'quote';

/** 正文文档。 */
export interface Doc {
  text: string;
  marks: Mark[];
  links: LinkRange[];
  blocks: BlockType[];
}

/** 行内格式的固定顺序，序列化时按此顺序嵌套标签。 */
const MARK_ORDER: MarkType[] = ['bold', 'italic', 'underline'];

/** 格式种类到标签名的映射。 */
const MARK_TAG: Record<MarkType, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
};

/** 转义 HTML 文本节点。 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 只有 http(s)、mailto 与站内绝对路径允许出现在链接里。 */
export function isSafeHref(href: string): boolean {
  return /^(https?:|mailto:|\/)/i.test(href);
}

/** 把 \r\n / \r 归一成 \n；textarea 与粘贴内容都可能带 Windows / 老 Mac 换行。 */
function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** 空文档。 */
export function createDoc(text = ''): Doc {
  const normalized = normalizeNewlines(text);
  return {
    text: normalized,
    marks: [],
    links: [],
    blocks: new Array<BlockType>(normalized.split('\n').length).fill('p'),
  };
}

/** 位置所在的行号（0 起）。 */
export function lineIndexAt(text: string, pos: number): number {
  const clamped = Math.max(0, Math.min(pos, text.length));
  let line = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/** 第 line 行在 text 中的起始偏移。 */
export function lineStartAt(text: string, line: number): number {
  let seen = 0;
  let index = 0;
  while (seen < line) {
    const next = text.indexOf('\n', index);
    if (next === -1) return text.length;
    index = next + 1;
    seen += 1;
  }
  return index;
}

/**
 * 求新旧文本的最小替换区间。
 *
 * 返回 [start, end) 表示旧文本中这段被换成了新文本中 [start, end + delta) 的部分。
 */
export function diffRange(
  prevText: string,
  nextText: string,
): { start: number; end: number; delta: number } {
  const max = Math.min(prevText.length, nextText.length);
  let prefix = 0;
  while (prefix < max && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < max - prefix &&
    prevText.charCodeAt(prevText.length - 1 - suffix) === nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  return {
    start: prefix,
    end: prevText.length - suffix,
    delta: nextText.length - prevText.length,
  };
}

/** 把偏移映射到「文本被替换之后」的位置。 */
function mapOffset(offset: number, start: number, end: number, delta: number): number {
  if (offset <= start) return offset;
  if (offset >= end) return offset + delta;
  return start;
}

/** 丢弃空区间并按起点排序、合并同类型相邻区间。 */
function normalizeMarks(marks: Mark[]): Mark[] {
  const kept = marks
    .filter((mark) => mark.end > mark.start)
    .sort((a, b) => a.start - b.start || MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
  const merged: Mark[] = [];
  for (const mark of kept) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.type === mark.type && mark.start <= last.end) {
      last.end = Math.max(last.end, mark.end);
      continue;
    }
    merged.push({ ...mark });
  }
  return merged;
}

/** 丢弃空区间并按起点排序、合并相邻同 href 区间。 */
function normalizeLinks(links: LinkRange[]): LinkRange[] {
  const kept = links
    .filter((link) => link.end > link.start)
    .sort((a, b) => a.start - b.start);
  const merged: LinkRange[] = [];
  for (const link of kept) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.href === link.href && link.start <= last.end) {
      last.end = Math.max(last.end, link.end);
      continue;
    }
    merged.push({ ...link });
  }
  return merged;
}

/**
 * 重算块数组。
 *
 * 未受替换影响的行沿用旧类型；替换出来的新行沿用被替换起点的行类型，
 * 这样在列表项中间回车仍然留在列表里，符合直觉。
 */
function remapBlocks(doc: Doc, nextText: string, start: number, end: number): BlockType[] {
  const oldLines = doc.text.split('\n').length;
  const newLines = nextText.split('\n').length;
  const headLine = lineIndexAt(doc.text, start);
  const tailLine = lineIndexAt(doc.text, end);
  const fallback: BlockType = doc.blocks[headLine] ?? 'p';
  const deltaLines = newLines - oldLines;
  const firstShiftedNew = headLine + (newLines - (oldLines - tailLine));

  const blocks: BlockType[] = [];
  for (let line = 0; line < newLines; line += 1) {
    if (line <= headLine) {
      blocks.push(doc.blocks[line] ?? fallback);
      continue;
    }
    if (line >= firstShiftedNew) {
      blocks.push(doc.blocks[line - deltaLines] ?? fallback);
      continue;
    }
    blocks.push(fallback);
  }
  return blocks;
}

/** 归一化格式与链接区间（合并相邻、丢弃空区间）。 */
export function normalizeDoc(doc: Doc): Doc {
  return { ...doc, marks: normalizeMarks(doc.marks), links: normalizeLinks(doc.links) };
}

/** 应用一次文本变化。 */
export function applyTextChange(doc: Doc, nextText: string): Doc {
  if (nextText === doc.text) return doc;
  const { start, end, delta } = diffRange(doc.text, nextText);

  const marks = normalizeMarks(
    doc.marks.map((mark) => ({
      start: mapOffset(mark.start, start, end, delta),
      end: mapOffset(mark.end, start, end, delta),
      type: mark.type,
    })),
  );

  const links = normalizeLinks(
    doc.links.map((link) => ({
      start: mapOffset(link.start, start, end, delta),
      end: mapOffset(link.end, start, end, delta),
      href: link.href,
    })),
  );

  return {
    text: nextText,
    marks,
    links,
    blocks: remapBlocks(doc, nextText, start, end),
  };
}

/** 光标处是否带指定格式。 */
export function hasMarkAt(doc: Doc, pos: number, type: MarkType): boolean {
  const from = pos > 0 ? pos - 1 : pos;
  const to = pos > 0 ? pos : pos + 1;
  return doc.marks.some((mark) => mark.type === type && mark.start < to && mark.end > from);
}

/** 区间是否被指定格式完整覆盖。 */
export function isMarkedRange(doc: Doc, start: number, end: number, type: MarkType): boolean {
  if (end <= start) return hasMarkAt(doc, start, type);
  let covered = start;
  for (const mark of doc.marks) {
    if (mark.type !== type || mark.end <= covered) continue;
    if (mark.start > covered) return false;
    covered = Math.max(covered, mark.end);
    if (covered >= end) return true;
  }
  return covered >= end;
}

/**
 * 切换行内格式。
 *
 * 选区已被该格式完整覆盖时取消，否则整段加上——不会留下「半段加粗」这种
 * 需要再点两次才能收拾的状态。
 */
export function toggleMark(doc: Doc, start: number, end: number, type: MarkType): Doc {
  if (end <= start) return doc;
  if (isMarkedRange(doc, start, end, type)) {
    const marks: Mark[] = [];
    for (const mark of doc.marks) {
      if (mark.type !== type || mark.end <= start || mark.start >= end) {
        marks.push(mark);
        continue;
      }
      if (mark.start < start) marks.push({ ...mark, end: start });
      if (mark.end > end) marks.push({ ...mark, start: end });
    }
    return { ...doc, marks: normalizeMarks(marks) };
  }
  return { ...doc, marks: normalizeMarks([...doc.marks, { start, end, type }]) };
}

/** 在 [start, end) 上补一段格式（用于「先点按钮、再输入」的待生效格式）。 */
export function addMark(doc: Doc, start: number, end: number, type: MarkType): Doc {
  if (end <= start) return doc;
  return { ...doc, marks: normalizeMarks([...doc.marks, { start, end, type }]) };
}

/** 区间覆盖到的所有行号。 */
export function linesInRange(text: string, start: number, end: number): number[] {
  const first = lineIndexAt(text, start);
  const last = lineIndexAt(text, end);
  const lines: number[] = [];
  for (let line = first; line <= last; line += 1) lines.push(line);
  return lines;
}

/** 位置处的块类型。 */
export function blockAt(doc: Doc, pos: number): BlockType {
  return doc.blocks[lineIndexAt(doc.text, pos)] ?? 'p';
}

/** 切换块类型；选区涉及的每一行都是该类型时退回正文。 */
export function toggleBlock(doc: Doc, start: number, end: number, type: BlockType): Doc {
  const lines = linesInRange(doc.text, start, end);
  const allSame = lines.every((line) => (doc.blocks[line] ?? 'p') === type);
  const blocks = doc.blocks.slice();
  for (const line of lines) {
    blocks[line] = allSame ? 'p' : type;
  }
  return { ...doc, blocks };
}

/** 把一行按每行字数硬切成若干视觉行；按码点切，emoji / 生僻字不会被劈成两半。 */
export function splitVisualRows(text: string, perLine: number): string[] {
  const width = Math.max(1, perLine);
  const chars = Array.from(text);
  if (chars.length === 0) return [''];
  const rows: string[] = [];
  for (let index = 0; index < chars.length; index += width) {
    rows.push(chars.slice(index, index + width).join(''));
  }
  return rows;
}

/** 一个视觉行（纸面上的一行或竖排的一列）。 */
export interface VisualRow {
  /** 逻辑行号 */
  line: number;
  /** 该逻辑行的第几个视觉行 */
  indexInLine: number;
  /** 是否为该逻辑行的最后一段（决定行末是否拉伸对齐） */
  last: boolean;
  /** 文本起始偏移（含） */
  start: number;
  /** 文本结束偏移（不含） */
  end: number;
  /** 行内文本 */
  text: string;
  /** 块类型 */
  type: BlockType;
}

/**
 * 展开成视觉行。
 *
 * 分页、光标定位、点击命中都基于这份结果，因此它必须与纸张网格
 * （每行 perLine 字）完全一致，不能依赖浏览器换行。
 */
export function visualRows(doc: Doc, perLine: number): VisualRow[] {
  const rows: VisualRow[] = [];
  const lines = doc.text.split('\n');
  let offset = 0;
  for (let line = 0; line < lines.length; line += 1) {
    const type = doc.blocks[line] ?? 'p';
    const chunks = splitVisualRows(lines[line], perLine);
    for (let index = 0; index < chunks.length; index += 1) {
      rows.push({
        line,
        indexInLine: index,
        last: index === chunks.length - 1,
        start: offset,
        end: offset + chunks[index].length,
        text: chunks[index],
        type,
      });
      offset += chunks[index].length;
    }
    offset += 1;
  }
  return rows;
}

/** 位置落在第几个视觉行。 */
export function rowIndexAt(rows: VisualRow[], pos: number): number {
  for (let index = 0; index < rows.length; index += 1) {
    if (pos < rows[index].end) return index;
  }
  return rows.length - 1;
}

/** 一行的内联片段：同一组格式与链接下的连续文本。 */
export interface InlineSegment {
  start: number;
  text: string;
  marks: MarkType[];
  href?: string;
}

/**
 * 取出一段区间内的内联片段。
 *
 * 只在格式 / 链接的边界处切开，因此 span 数量与格式段数同阶，
 * 不会退化成「每个字一个 span」。
 */
export function inlineSegments(doc: Doc, start: number, end: number): InlineSegment[] {
  if (end <= start) return [];
  const cuts = new Set<number>([start, end]);
  for (const mark of doc.marks) {
    if (mark.start > start && mark.start < end) cuts.add(mark.start);
    if (mark.end > start && mark.end < end) cuts.add(mark.end);
  }
  for (const link of doc.links) {
    if (link.start > start && link.start < end) cuts.add(link.start);
    if (link.end > start && link.end < end) cuts.add(link.end);
  }
  const points = Array.from(cuts).sort((a, b) => a - b);

  const segments: InlineSegment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index];
    const to = points[index + 1];
    if (to <= from) continue;
    const marks = MARK_ORDER.filter((type) =>
      doc.marks.some((mark) => mark.type === type && mark.start <= from && mark.end >= to),
    );
    const href = doc.links.find((link) => link.start <= from && link.end >= to)?.href;
    segments.push({ start: from, text: doc.text.slice(from, to), marks, href });
  }
  return segments;
}

/** 一行的起始与结束偏移。 */
function lineBounds(text: string, line: number): { start: number; end: number } {
  const start = lineStartAt(text, line);
  const next = text.indexOf('\n', start);
  return { start, end: next === -1 ? text.length : next };
}

/** 把一行渲染成 HTML（不含块级标签）。 */
function inlineHtml(doc: Doc, line: number): string {
  const { start, end } = lineBounds(doc.text, line);
  const segments = inlineSegments(doc, start, end);
  if (segments.length === 0) return '';
  return segments
    .map((segment) => {
      let html = escapeHtml(segment.text);
      for (const type of [...segment.marks].reverse()) {
        const tag = MARK_TAG[type];
        html = `<${tag}>${html}</${tag}>`;
      }
      if (segment.href !== undefined && isSafeHref(segment.href)) {
        html = `<a href="${escapeHtml(segment.href)}">${html}</a>`;
      }
      return html;
    })
    .join('');
}

/**
 * 序列化成服务端白名单内的 HTML。
 *
 * 白名单见 apps/api/src/modules/letter/public-letter.service.ts 的 ALLOWED_TAGS：
 * p br strong b em i u ul ol li blockquote a h1 h2 h3。这里只用其中一部分，
 * 因此无论用户怎么编辑，落库前的清洗都不会删掉用户看到的格式。
 */
export function toHtml(doc: Doc): string {
  const lines = doc.text.split('\n');
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const type = doc.blocks[index] ?? 'p';
    if (type === 'ul' || type === 'ol') {
      const tag = type === 'ul' ? 'ul' : 'ol';
      const items: string[] = [];
      while (index < lines.length && (doc.blocks[index] ?? 'p') === type) {
        const inner = inlineHtml(doc, index);
        items.push(`<li>${inner.length > 0 ? inner : '<br>'}</li>`);
        index += 1;
      }
      out.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }
    if (type === 'quote') {
      const quotes: string[] = [];
      while (index < lines.length && (doc.blocks[index] ?? 'p') === 'quote') {
        const inner = inlineHtml(doc, index);
        quotes.push(`<p>${inner.length > 0 ? inner : '<br>'}</p>`);
        index += 1;
      }
      out.push(`<blockquote>${quotes.join('')}</blockquote>`);
      continue;
    }
    const inner = inlineHtml(doc, index);
    out.push(`<p>${inner.length > 0 ? inner : '<br>'}</p>`);
    index += 1;
  }
  return out.join('');
}

type Token =
  | { kind: 'text'; value: string; marks: MarkType[]; href?: string }
  | { kind: 'block'; type: BlockType };

interface WalkContext {
  marks: MarkType[];
  href?: string;
  listType?: BlockType;
  quote: boolean;
}

const LIST_TAGS = new Set(['ul', 'ol']);
const PLAIN_BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'section', 'article']);
const INLINE_MARK_TAGS: Record<string, MarkType> = {
  strong: 'bold',
  b: 'bold',
  em: 'italic',
  i: 'italic',
  u: 'underline',
};

/** 子节点是否已经产生了块终止符（含 <br> 造成的换行）。 */
function endsWithBlock(tokens: Token[]): boolean {
  return tokens.length > 0 && tokens[tokens.length - 1].kind === 'block';
}

function walkChildren(element: Element, context: WalkContext, tokens: Token[], fallback: BlockType): void {
  const before = tokens.length;
  for (const child of Array.from(element.childNodes)) {
    walk(child, context, tokens);
  }
  if (tokens.length === before || !endsWithBlock(tokens)) {
    tokens.push({ kind: 'block', type: fallback });
  }
}

function walk(node: Node, context: WalkContext, tokens: Token[]): void {
  if (node.nodeType === 3) {
    const value = (node.textContent ?? '').replace(/\u00a0/g, ' ');
    if (value.length === 0) return;
    // 文本节点里也可能嵌着 \n（HTML 源码换行、粘贴的纯文本）。
    // 每个换行都要补一个块终止符，否则 blocks.length 会小于 text 行数，
    // 破坏「一个物理行一个块」的不变量。块类型继承当前 quote/list 上下文。
    const parts = value.split('\n');
    const blockType: BlockType = context.quote ? 'quote' : (context.listType ?? 'p');
    for (let i = 0; i < parts.length; i += 1) {
      if (parts[i].length > 0) {
        tokens.push({ kind: 'text', value: parts[i], marks: context.marks, href: context.href });
      }
      if (i < parts.length - 1) {
        tokens.push({ kind: 'block', type: blockType });
      }
    }
    return;
  }
  if (node.nodeType !== 1) return;

  const element = node as Element;
  const tag = element.tagName.toLowerCase();

  if (tag === 'br') {
    tokens.push({ kind: 'block', type: context.quote ? 'quote' : (context.listType ?? 'p') });
    return;
  }
  if (LIST_TAGS.has(tag)) {
    const listType: BlockType = tag === 'ul' ? 'ul' : 'ol';
    for (const child of Array.from(element.childNodes)) {
      walk(child, { ...context, listType }, tokens);
    }
    return;
  }
  if (tag === 'li') {
    walkChildren(element, context, tokens, context.listType ?? 'p');
    return;
  }
  if (tag === 'blockquote') {
    walkChildren(element, { ...context, quote: true }, tokens, 'quote');
    return;
  }
  if (PLAIN_BLOCK_TAGS.has(tag)) {
    walkChildren(element, context, tokens, context.quote ? 'quote' : 'p');
    return;
  }
  if (tag === 'a') {
    const raw = element.getAttribute('href') ?? '';
    const href = isSafeHref(raw) ? raw : undefined;
    for (const child of Array.from(element.childNodes)) {
      walk(child, href === undefined ? context : { ...context, href }, tokens);
    }
    return;
  }
  const markType = INLINE_MARK_TAGS[tag];
  if (markType !== undefined) {
    const marks = context.marks.includes(markType) ? context.marks : [...context.marks, markType];
    for (const child of Array.from(element.childNodes)) {
      walk(child, { ...context, marks }, tokens);
    }
    return;
  }
  for (const child of Array.from(element.childNodes)) {
    walk(child, context, tokens);
  }
}

/**
 * 解析 HTML 成文档模型。
 *
 * 只认白名单内的标签，其余标签的内容照常保留（只丢标签本身），
 * 因此草稿里混进来的 <span style> 之类不会造成文字丢失。
 */
export function fromHtml(html: string): Doc {
  const normalized = normalizeNewlines(html);
  if (normalized.trim().length === 0) return createDoc('');

  const template = document.createElement('template');
  template.innerHTML = normalized;
  const tokens: Token[] = [];
  for (const child of Array.from(template.content.childNodes)) {
    walk(child, { marks: [], quote: false }, tokens);
  }

  let text = '';
  const marks: Mark[] = [];
  const links: LinkRange[] = [];
  const blocks: BlockType[] = [];

  for (const token of tokens) {
    if (token.kind === 'text') {
      const start = text.length;
      text += token.value;
      for (const type of token.marks) marks.push({ start, end: text.length, type });
      if (token.href !== undefined) links.push({ start, end: text.length, href: token.href });
      continue;
    }
    blocks.push(token.type);
    text += '\n';
  }

  // 每个 block token 恰好产出一个 \n；去掉末尾 \n 后 blocks 数量与行数仍相等。
  if (text.endsWith('\n')) {
    text = text.slice(0, -1);
  }
  // 兜底：walk 已为每个文本节点内的 \n 补了块终止符，这里只处理裸文本节点
  // （直接挂在 template.content 下、没有块包裹）造成的缺口。
  const lineCount = text.split('\n').length;
  while (blocks.length > lineCount) blocks.pop();
  while (blocks.length < lineCount) blocks.push(blocks[blocks.length - 1] ?? 'p');
  if (blocks.length === 0) blocks.push('p');

  return normalizeDoc({ text, marks, links, blocks });
}
