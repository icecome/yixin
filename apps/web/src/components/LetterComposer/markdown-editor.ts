/**
 * Markdown 正文编辑器内核：一份纯文本 + 撤销 / 重做栈 + 格式化命令。
 *
 * 写作区的唯一真值是 Markdown 源文本（textarea）。格式命令直接改写文本
 * （**粗体**、_斜体_、<u>下划线</u>、- 列表、1. 列表、> 引用），
 * 预览由 markdownToHtml 把同一份文本转成服务端白名单内的 HTML。
 *
 * 为什么不用 GridEditor：
 * 网格编辑器按「每行 N 个字」逐字排版，光标 / 换行 / 选区都按字格计算，
 * 写作区只想要普通的流式编辑体验，留给浏览器原生排版即可。
 *
 * 下划线没有 Markdown 语法，沿用 <u>…</u>（服务端 ALLOWED_TAGS 包含 u）。
 * 其余输出只用 p / br / strong / em / ul / ol / li / blockquote，
 * 保证落库前的白名单清洗不会删掉用户看到的格式。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { EditorAdapter, EditorChangePayload, EditorCommand } from './types';
import { fromHtml, lineIndexAt, lineStartAt, type Doc } from './doc';

const HISTORY_LIMIT = 100;

interface HistoryEntry {
  text: string;
  start: number;
  end: number;
}

export interface TextAdapterOptions {
  /** 内容变化回调 */
  onChange: (payload: EditorChangePayload) => void;
  /** 初始 HTML（草稿 / 回信引文），挂载后由外部通过 setHTML 写入 */
  initialHtml?: string;
  /** 初始挂载时是否把焦点放进正文 */
  autoFocus?: boolean;
}

export interface TextAdapterResult {
  /** 挂到 textarea 上 */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 当前 Markdown 文本 */
  value: string;
  /** 是否有可撤销的步骤 */
  canUndo: boolean;
  /** 是否有可重做的步骤 */
  canRedo: boolean;
  /** 输入框变更 */
  handleChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  /** 对外契约 */
  adapter: EditorAdapter;
}

const MARK_COMMANDS: Partial<Record<EditorCommand, 'bold' | 'italic' | 'underline'>> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
};

const BLOCK_COMMANDS: Partial<Record<EditorCommand, 'bulletList' | 'orderedList' | 'blockquote'>> = {
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  blockquote: 'blockquote',
};

/** 行内标记。 */
interface InlineMarker {
  open: string;
  close: string;
}

const MARKERS: Record<'bold' | 'italic' | 'underline', InlineMarker> = {
  bold: { open: '**', close: '**' },
  italic: { open: '_', close: '_' },
  underline: { open: '<u>', close: '</u>' },
};

interface TextEdit {
  text: string;
  start: number;
  end: number;
}

/** 选区所在行的起止（含行首、不含换行符）。 */
function lineRange(text: string, start: number, end: number): { from: number; to: number } {
  const from = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  let to = text.indexOf('\n', end);
  if (to === -1) to = text.length;
  return { from, to };
}

/** 选中区间覆盖到的所有行（含首尾）。 */
function lineSpans(text: string, start: number, end: number): Array<{ from: number; to: number }> {
  const spans: Array<{ from: number; to: number }> = [];
  let cursor = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  // 选区末尾恰好落在行首时，不把下一行算进来
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  for (;;) {
    let next = text.indexOf('\n', cursor);
    if (next === -1) next = text.length;
    spans.push({ from: cursor, to: next });
    if (next >= last || next === text.length) break;
    cursor = next + 1;
  }
  return spans;
}

/** 在选区内切换行内标记；无选区时插入一对空标记并把光标放在中间。 */
function toggleInline(input: string, start: number, end: number, marker: InlineMarker): TextEdit {
  const selected = input.slice(start, end);

  // 选区本身就是带标记的完整片段：去掉标记
  if (
    selected.length >= marker.open.length + marker.close.length &&
    selected.startsWith(marker.open) &&
    selected.endsWith(marker.close)
  ) {
    const inner = selected.slice(marker.open.length, selected.length - marker.close.length);
    return { text: input.slice(0, start) + inner + input.slice(end), start, end: start + inner.length };
  }

  // 选区两侧紧挨着标记：去掉两侧标记
  if (
    input.slice(Math.max(0, start - marker.open.length), start) === marker.open &&
    input.slice(end, end + marker.close.length) === marker.close
  ) {
    const from = Math.max(0, start - marker.open.length);
    const to = end + marker.close.length;
    return {
      text: input.slice(0, from) + selected + input.slice(to),
      start: from,
      end: from + selected.length,
    };
  }

  if (start === end) {
    const text = input.slice(0, start) + marker.open + marker.close + input.slice(end);
    return { text, start: start + marker.open.length, end: start + marker.open.length };
  }

  return {
    text: input.slice(0, start) + marker.open + selected + marker.close + input.slice(end),
    start: start + marker.open.length,
    end: end + marker.open.length,
  };
}

const PREFIX: Record<'bulletList' | 'orderedList' | 'blockquote', string> = {
  bulletList: '- ',
  orderedList: '1. ',
  blockquote: '> ',
};

/** 多行前缀切换：全部行已带前缀则去掉，否则统一加上。 */
function toggleBlockPrefix(
  input: string,
  start: number,
  end: number,
  kind: 'bulletList' | 'orderedList' | 'blockquote',
): TextEdit {
  const prefix = PREFIX[kind];
  // 列表与引用互斥：换列表类型时先去掉另一种前缀
  const otherPrefix =
    kind === 'bulletList' ? '1. ' : kind === 'orderedList' ? '- ' : null;

  const spans = lineSpans(input, start, end);
  const lines = spans.map((span) => input.slice(span.from, span.to));
  const has = (line: string): boolean => line.startsWith(prefix);
  const allHave = lines.every(has);
  const allOther = otherPrefix !== null && lines.every((line) => line.startsWith(otherPrefix));

  const strip = (line: string): string => {
    if (line.startsWith(prefix)) return line.slice(prefix.length);
    if (otherPrefix !== null && line.startsWith(otherPrefix)) return line.slice(otherPrefix.length);
    return line;
  };

  let nextText = input.slice(0, spans[0].from);
  let deltaBefore = 0;
  let deltaEnd = 0;
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    const line = lines[i];
    let nextLine: string;
    if (allHave) nextLine = strip(line);
    else if (allOther) nextLine = prefix + strip(line);
    else nextLine = prefix + line;
    const change = nextLine.length - line.length;
    if (span.to <= start) deltaBefore += change;
    if (span.to <= end) deltaEnd += change;
    nextText += nextLine + (i < spans.length - 1 ? '\n' : '');
  }
  nextText += input.slice(spans[spans.length - 1].to);

  return {
    text: nextText,
    start: Math.max(0, start + deltaBefore),
    end: Math.max(0, end + deltaEnd),
  };
}

/** 查询某命令在选区处是否处于激活态。 */
function isActiveIn(input: string, start: number, end: number, command: EditorCommand): boolean {
  if (command === 'bold' || command === 'italic' || command === 'underline') {
    const marker = MARKERS[command];
    if (end > start) {
      const selected = input.slice(start, end);
      return (
        selected.startsWith(marker.open) &&
        selected.endsWith(marker.close) &&
        selected.length >= marker.open.length + marker.close.length
      );
    }
    return (
      input.slice(Math.max(0, start - marker.open.length), start) === marker.open &&
      input.slice(end, end + marker.close.length) === marker.close
    );
  }
  const kind = BLOCK_COMMANDS[command];
  if (kind !== undefined) {
    const prefix = PREFIX[kind];
    const { from, to } = lineRange(input, start, end);
    const line = input.slice(from, to);
    return line.length === 0 || line.startsWith(prefix) || line.startsWith(prefix.trimEnd());
  }
  return false;
}

/** 执行命令，返回新的文本与选区。 */
function applyCommand(input: string, start: number, end: number, command: EditorCommand): TextEdit {
  const mark = MARK_COMMANDS[command];
  if (mark !== undefined) return toggleInline(input, start, end, MARKERS[mark]);
  const kind = BLOCK_COMMANDS[command];
  if (kind !== undefined) return toggleBlockPrefix(input, start, end, kind);
  return { text: input, start, end };
}

/** 把选区同步到 textarea 并聚焦。 */
function restoreSelection(node: HTMLTextAreaElement, start: number, end: number): void {
  const safeStart = Math.max(0, Math.min(start, node.value.length));
  const safeEnd = Math.max(safeStart, Math.min(end, node.value.length));
  node.focus();
  node.setSelectionRange(safeStart, safeEnd);
}

/** 编辑器内核。 */
export function useTextAdapter(options: TextAdapterOptions): TextAdapterResult {
  const { onChange, initialHtml, autoFocus = false } = options;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [value, setValue] = useState('');
  const [historyDepth, setHistoryDepth] = useState({ undo: 0, redo: 0 });

  const valueRef = useRef('');
  const onChangeRef = useRef(onChange);
  const undoRef = useRef<HistoryEntry[]>([]);
  const redoRef = useRef<HistoryEntry[]>([]);

  // 最近一次在 textarea 里看到的选区：菜单按钮抢焦点后 textarea 的
  // selectionStart/End 可能归零，格式命令必须作用在用户原来的选区上
  const savedSelectionRef = useRef({ start: 0, end: 0 });
  const optionsRef = useRef({
    selection: () => {
      const node = textareaRef.current;
      if (node !== null && document.activeElement === node) {
        return { start: node.selectionStart, end: node.selectionEnd };
      }
      return savedSelectionRef.current;
    },
  });
  const rememberSelection = useCallback((node: HTMLTextAreaElement) => {
    savedSelectionRef.current = { start: node.selectionStart, end: node.selectionEnd };
  }, []);

  valueRef.current = value;
  onChangeRef.current = onChange;

  /** 提交一次变更：写历史、通知外部。 */
  const commit = useCallback(
    (next: TextEdit, opts?: { history?: boolean; caret?: { start: number; end: number } }) => {
      const prev = valueRef.current;
      const prevSel = optionsRef.current.selection();
      if (opts?.history !== false) {
        undoRef.current.push({ text: prev, start: prevSel.start, end: prevSel.end });
        if (undoRef.current.length > HISTORY_LIMIT) undoRef.current.shift();
        redoRef.current = [];
      }
      valueRef.current = next.text;
      setValue(next.text);
      setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });

      const node = textareaRef.current;
      if (node !== null) {
        if (node.value !== next.text) node.value = next.text;
        if (opts?.caret !== undefined) restoreSelection(node, opts.caret.start, opts.caret.end);
      }
      onChangeRef.current({ html: toAdapterHtml(next.text), text: next.text });
    },
    [],
  );

  /** textarea 输入：记历史，同步外部。 */
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      const next = event.target.value;
      const prev = valueRef.current;
      if (next === prev) return;
      const prevSel = optionsRef.current.selection();
      undoRef.current.push({ text: prev, start: prevSel.start, end: prevSel.end });
      if (undoRef.current.length > HISTORY_LIMIT) undoRef.current.shift();
      redoRef.current = [];
      valueRef.current = next;
      setValue(next);
      setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });
      onChangeRef.current({ html: toAdapterHtml(next), text: next });
    },
    [],
  );

  const undo = useCallback(() => {
    const entry = undoRef.current.pop();
    if (entry === undefined) return;
    const node = textareaRef.current;
    const prevSel = optionsRef.current.selection();
    redoRef.current.push({ text: valueRef.current, start: prevSel.start, end: prevSel.end });
    valueRef.current = entry.text;
    setValue(entry.text);
    setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });
    if (node !== null) {
      node.value = entry.text;
      restoreSelection(node, entry.start, entry.end);
    }
    onChangeRef.current({ html: toAdapterHtml(entry.text), text: entry.text });
  }, []);

  const redo = useCallback(() => {
    const entry = redoRef.current.pop();
    if (entry === undefined) return;
    const node = textareaRef.current;
    const prevSel = optionsRef.current.selection();
    undoRef.current.push({ text: valueRef.current, start: prevSel.start, end: prevSel.end });
    valueRef.current = entry.text;
    setValue(entry.text);
    setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });
    if (node !== null) {
      node.value = entry.text;
      restoreSelection(node, entry.start, entry.end);
    }
    onChangeRef.current({ html: toAdapterHtml(entry.text), text: entry.text });
  }, []);

  const run = useCallback(
    (command: EditorCommand) => {
      if (command === 'undo') {
        undo();
        return;
      }
      if (command === 'redo') {
        redo();
        return;
      }
      const current = valueRef.current;
      const sel = optionsRef.current.selection();
      const start = Math.max(0, Math.min(sel.start, current.length));
      const end = Math.max(start, Math.min(sel.end, current.length));
      // 菜单按钮抢走了焦点：执行前记下 textarea 的旧选区，执行后恢复并聚焦
      const next = applyCommand(current, start, end, command);
      if (next.text === current && next.start === start && next.end === end) return;
      commit(next, { caret: { start: next.start, end: next.end } });
    },
    [commit, redo, undo],
  );

  const isActive = useCallback((command: EditorCommand) => {
    const current = valueRef.current;
    const sel = optionsRef.current.selection();
    const start = Math.max(0, Math.min(sel.start, current.length));
    const end = Math.max(start, Math.min(sel.end, current.length));
    return isActiveIn(current, start, end, command);
  }, []);

  const adapter = useMemo<EditorAdapter>(
    () => ({
      getMountNode: () => textareaRef.current,
      getHTML: () => toAdapterHtml(valueRef.current),
      getText: () => valueRef.current,
      setHTML: (html: string) => {
        const next = htmlToMarkdown(html);
        undoRef.current = [];
        redoRef.current = [];
        commit({ text: next, start: next.length, end: next.length }, { history: false, caret: { start: next.length, end: next.length } });
      },
      run,
      isActive,
      focus: () => {
        textareaRef.current?.focus();
      },
      capabilities: { image: false, markdown: true },
    }),
    [commit, isActive, run],
  );

  // 原生撤销快捷键走自己的历史栈（Firefox 不触发 input，统一拦截）
  useEffect(() => {
    const node = textareaRef.current;
    if (node === null) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        redo();
      }
    };
    const handleSelect = (): void => rememberSelection(node);
    node.addEventListener('keydown', handleKeyDown);
    node.addEventListener('select', handleSelect);
    node.addEventListener('click', handleSelect);
    node.addEventListener('keyup', handleSelect);
    node.addEventListener('blur', handleSelect);
    return () => {
      node.removeEventListener('keydown', handleKeyDown);
      node.removeEventListener('select', handleSelect);
      node.removeEventListener('click', handleSelect);
      node.removeEventListener('keyup', handleSelect);
      node.removeEventListener('blur', handleSelect);
    };
  }, [undo, redo, rememberSelection]);

  // 挂载后写入初始内容（草稿 / 回信引文），只执行一次
  const initialAppliedRef = useRef(false);
  useEffect(() => {
    if (initialAppliedRef.current) return;
    initialAppliedRef.current = true;
    const html = initialHtml ?? '';
    if (html.trim().length > 0) {
      const next = htmlToMarkdown(html);
      undoRef.current = [];
      redoRef.current = [];
      commit({ text: next, start: next.length, end: next.length }, { history: false });
    }
    if (autoFocus) textareaRef.current?.focus();
  }, [initialHtml, autoFocus, commit]);

  return {
    textareaRef,
    value,
    canUndo: historyDepth.undo > 0,
    canRedo: historyDepth.redo > 0,
    handleChange,
    adapter,
  };
}

/* ═══════════════════════════ Markdown ⇄ HTML ═══════════════════════════ */

/** 转义 HTML 文本。 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 行内 Markdown → HTML。
 * 顺序：先转义，再识别 **粗体**、_斜体_、<u>下划线</u>（写作时由格式命令插入的
 * 字面标签，转义后还原）、[文字](链接)。粗体先于斜体，避免 ** 被当成斜体。
 */
function renderInline(line: string): string {
  // 先把写作命令插入的 <u>…</u> 换成占位符，避免被转义
  const UNDERLINE = '\u0000U\u0000';
  const CLOSE_UNDERLINE = '\u0000/U\u0000';
  let text = line.replace(/<u>/g, UNDERLINE).replace(/<\/u>/g, CLOSE_UNDERLINE);
  text = escapeHtml(text);

  // 链接 [text](href)，href 只允许白名单协议
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) => {
    const decoded = href.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|mailto:|\/)/i.test(decoded)) return match;
    return `<a href="${href}">${label}</a>`;
  });

  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^\w])_([^_]+)_(?=[^\w]|$)/g, '$1<em>$2</em>');

  return text.split(UNDERLINE).join('<u>').split(CLOSE_UNDERLINE).join('</u>');
}

interface MdLine {
  kind: 'paragraph' | 'ul' | 'ol' | 'quote';
  text: string;
}

const UL_RE = /^\s*[-*+]\s+(.*)$/;
const OL_RE = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;

/** Markdown 源文本 → 服务端白名单内的 HTML（与 doc.ts toHtml 的结构一致）。 */
export function markdownToHtml(markdown: string): string {
  const lines = markdown.split('\n');
  const out: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (UL_RE.test(line)) {
      const items: string[] = [];
      while (index < lines.length && UL_RE.test(lines[index])) {
        const item = UL_RE.exec(lines[index])?.[1] ?? '';
        items.push(`<li>${renderInline(item)}</li>`);
        index += 1;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (OL_RE.test(line)) {
      const items: string[] = [];
      while (index < lines.length && OL_RE.test(lines[index])) {
        const item = OL_RE.exec(lines[index])?.[1] ?? '';
        items.push(`<li>${renderInline(item)}</li>`);
        index += 1;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (QUOTE_RE.test(line)) {
      const quotes: string[] = [];
      while (index < lines.length && QUOTE_RE.test(lines[index])) {
        const quote = QUOTE_RE.exec(lines[index])?.[1] ?? '';
        quotes.push(`<p>${renderInline(quote)}</p>`);
        index += 1;
      }
      out.push(`<blockquote>${quotes.join('')}</blockquote>`);
      continue;
    }
    const inner = renderInline(line);
    out.push(`<p>${inner.length > 0 ? inner : '<br>'}</p>`);
    index += 1;
  }
  return out.join('');
}

/** 交给上层的内容 HTML：空文本时返回空串（与旧 EditorChangePayload 语义一致）。 */
function toAdapterHtml(markdown: string): string {
  return markdown.trim().length === 0 ? '' : markdownToHtml(markdown);
}

/**
 * HTML（草稿 / 回信引文）→ Markdown 文本。
 * 先复用文档模型 fromHtml 解析（白名单内的标签 → text / marks / links / blocks），
 * 再把 marks、links、blocks 还原成 Markdown 记号。旧草稿没有 Markdown 记号，
 * 但格式在 HTML 里，这一步保证恢复后看到的格式不丢。
 */
export function htmlToMarkdown(html: string): string {
  const doc = fromHtml(html);
  let out = '';
  const lineCount = doc.blocks.length;
  for (let line = 0; line < lineCount; line += 1) {
    const start = lineStartAt(doc.text, line);
    const end = line === lineCount - 1 ? doc.text.length : doc.text.indexOf('\n', start) === -1 ? doc.text.length : doc.text.indexOf('\n', start);
    const lineText = doc.text.slice(start, Math.max(start, end));
    const wrapped = wrapLine(doc, start, lineText);
    const block = doc.blocks[line] ?? 'p';
    const prefix = block === 'ul' ? '- ' : block === 'ol' ? '1. ' : block === 'quote' ? '> ' : '';
    out += prefix + wrapped + (line < lineCount - 1 ? '\n' : '');
  }
  return out;
}

/** 把一行里 marks / links 包裹成 Markdown 记号（同一区间多格式时按粗体→斜体→下划线→链接嵌套）。 */
function wrapLine(doc: Doc, lineStart: number, lineText: string): string {
  if (lineText.length === 0) return '';
  const lineEnd = lineStart + lineText.length;
  const cuts = new Set<number>([lineStart, lineEnd]);
  for (const mark of doc.marks) {
    if (mark.start > lineStart && mark.start < lineEnd) cuts.add(mark.start);
    if (mark.end > lineStart && mark.end < lineEnd) cuts.add(mark.end);
  }
  for (const link of doc.links) {
    if (link.start > lineStart && link.start < lineEnd) cuts.add(link.start);
    if (link.end > lineStart && link.end < lineEnd) cuts.add(link.end);
  }
  const points = Array.from(cuts).sort((a, b) => a - b);
  let out = '';
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    let seg = doc.text.slice(from, to);
    const hasMark = (type: 'bold' | 'italic' | 'underline'): boolean =>
      doc.marks.some((mark) => mark.type === type && mark.start <= from && mark.end >= to);
    if (hasMark('underline')) seg = `<u>${seg}</u>`;
    if (hasMark('italic')) seg = `_${seg}_`;
    if (hasMark('bold')) seg = `**${seg}**`;
    const link = doc.links.find((item) => item.start <= from && item.end >= to);
    if (link !== undefined) seg = `[${seg}](${link.href})`;
    out += seg;
  }
  return out;
}

/** 行号换算辅助（供测试与调用方定位行）。 */
export function lineOf(text: string, pos: number): number {
  return lineIndexAt(text, pos);
}
