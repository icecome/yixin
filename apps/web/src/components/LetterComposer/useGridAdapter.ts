/**
 * 网格编辑器内核。
 *
 * 结构：一个透明的 textarea 承载全部输入（打字、输入法、粘贴、键盘导航、系统级撤销），
 * 可见层完全自绘，由 {@link Doc} 逐字渲染。
 *
 * 为什么这样拆：
 * - 浏览器只负责「文本」，因此不会产出 <div> / <br> 混排，序列化结果是确定的；
 * - 排版完全由纸张网格决定（每行 perLine 字），分页可以精确到行，不依赖浏览器换行；
 * - 撤销栈由本模块托管，切换视图（写作 / 预览）重建 DOM 也不会丢。
 *
 * textarea 用 pointer-events: none 挡住指针，点击命中由网格层换算成文本偏移，
 * 这样光标位置永远与用户点到的格子一致，不会出现「点了第三行、光标跳到第一行」。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Doc, MarkType } from './doc';
import {
  addMark,
  applyTextChange,
  blockAt,
  createDoc,
  diffRange,
  fromHtml,
  hasMarkAt,
  isMarkedRange,
  lineIndexAt,
  linesInRange,
  toHtml,
  toggleBlock,
  toggleMark,
} from './doc';
import type { EditorAdapter, EditorChangePayload, EditorCommand } from './types';

/** 选区（绝对偏移，半开区间）。 */
export interface GridSelection {
  start: number;
  end: number;
}

/** 历史栈深度上限。 */
const HISTORY_LIMIT = 200;

/** 需要选区非空才有意义的行内格式命令。 */
const MARK_COMMANDS: Record<string, MarkType> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
};

/** 块级命令到块类型的映射。 */
const BLOCK_COMMANDS: Record<string, Doc['blocks'][number]> = {
  bulletList: 'ul',
  orderedList: 'ol',
  blockquote: 'quote',
};

/**
 * 把一段解析好的文档插入到 [start, end)。
 *
 * 行数按「被替换的行区间」整体换掉：替换起点所在行保留原行首内容，
 * 因此在一行中间粘贴多行时，前半行与粘贴内容的第一行合并成同一行。
 */
function insertDoc(doc: Doc, start: number, end: number, fragment: Doc): Doc {
  const text = doc.text.slice(0, start) + fragment.text + doc.text.slice(end);
  const delta = fragment.text.length - (end - start);

  const map = (offset: number): number => {
    if (offset <= start) return offset;
    if (offset >= end) return offset + delta;
    return start;
  };

  const marks = [
    ...doc.marks.map((mark) => ({ ...mark, start: map(mark.start), end: map(mark.end) })),
    ...fragment.marks.map((mark) => ({
      ...mark,
      start: mark.start + start,
      end: mark.end + start,
    })),
  ];
  const links = [
    ...doc.links.map((link) => ({ ...link, start: map(link.start), end: map(link.end) })),
    ...fragment.links.map((link) => ({
      ...link,
      start: link.start + start,
      end: link.end + start,
    })),
  ];

  const headLine = lineIndexAt(doc.text, start);
  const tailLine = lineIndexAt(doc.text, end);
  const blocks = [
    ...doc.blocks.slice(0, headLine),
    ...fragment.blocks,
    ...doc.blocks.slice(tailLine + 1),
  ];

  const next: Doc = { text, marks, links, blocks };
  // 借一次「无变化」的文本比对把区间归一化（合并、去空）
  return applyTextChange({ ...next, text: doc.text }, text) as Doc;
}

/** 选项。 */
export interface GridAdapterOptions {
  /** 内容变化回调 */
  onChange: (payload: EditorChangePayload) => void;
  /** 每行字数（用于「先点格式再输入」时的行边界判断） */
  perLine: number;
}

/** 返回值。 */
export interface GridAdapterResult {
  /** 挂到隐藏 textarea 上 */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 当前文档（渲染用） */
  doc: Doc;
  /** 当前选区 */
  selection: GridSelection;
  /** 是否有可撤销的步骤 */
  canUndo: boolean;
  /** 是否有可重做的步骤 */
  canRedo: boolean;
  /** 撤销 / 重做栈深度 */
  historyDepth: { undo: number; redo: number };
  /** 对外契约 */
  adapter: EditorAdapter;
  /** 设置选区（pos 为绝对偏移） */
  setSelection: (start: number, end: number) => void;
  /** 把焦点交给隐藏输入框，并把选区落到 pos */
  focusAt: (pos: number) => void;
}

/** 编辑器内核。 */
export function useGridAdapter(options: GridAdapterOptions): GridAdapterResult {
  const { onChange, perLine } = options;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [doc, setDoc] = useState<Doc>(() => createDoc(''));
  const [selection, setSelectionState] = useState<GridSelection>({ start: 0, end: 0 });
  const [historyDepth, setHistoryDepth] = useState({ undo: 0, redo: 0 });

  const docRef = useRef(doc);
  const selRef = useRef(selection);
  const onChangeRef = useRef(onChange);
  const perLineRef = useRef(perLine);
  const pendingRef = useRef<MarkType[]>([]);
  const composingRef = useRef(false);
  const undoRef = useRef<{ doc: Doc; sel: GridSelection }[]>([]);
  const redoRef = useRef<{ doc: Doc; sel: GridSelection }[]>([]);
  const emittingRef = useRef(false);

  docRef.current = doc;
  selRef.current = selection;
  onChangeRef.current = onChange;
  perLineRef.current = perLine;

  /** 把文本写进隐藏 textarea 并保持选区。 */
  const writeTextarea = useCallback((text: string, sel: GridSelection) => {
    const node = textareaRef.current;
    if (node === null) return;
    if (node.value !== text) node.value = text;
    const start = Math.max(0, Math.min(sel.start, text.length));
    const end = Math.max(start, Math.min(sel.end, text.length));
    if (node.selectionStart !== start || node.selectionEnd !== end) {
      node.setSelectionRange(start, end);
    }
  }, []);

  /** 提交一次变更：写历史、同步 textarea、通知外部。 */
  const commit = useCallback(
    (next: Doc, nextSel: GridSelection, opts?: { history?: boolean; emit?: boolean }) => {
      const prev = docRef.current;
      const prevSel = selRef.current;
      if (opts?.history !== false) {
        undoRef.current.push({ doc: prev, sel: prevSel });
        if (undoRef.current.length > HISTORY_LIMIT) undoRef.current.shift();
        redoRef.current = [];
      }
      docRef.current = next;
      selRef.current = nextSel;
      setDoc(next);
      setSelectionState(nextSel);
      setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });
      writeTextarea(next.text, nextSel);
      if (opts?.emit !== false) {
        emittingRef.current = true;
        onChangeRef.current({ html: toHtml(next), text: next.text });
        emittingRef.current = false;
      }
    },
    [writeTextarea],
  );

  /** 从 textarea 读回文本，算出最小变更并落盘。 */
  const syncFromTextarea = useCallback(() => {
    const node = textareaRef.current;
    if (node === null) return;
    const nextText = node.value;
    const prev = docRef.current;
    if (nextText === prev.text) {
      const sel = { start: node.selectionStart, end: node.selectionEnd };
      selRef.current = sel;
      setSelectionState(sel);
      return;
    }

    const range = diffRange(prev.text, nextText);
    let next = applyTextChange(prev, nextText);

    // 「先点加粗、再打字」：把待生效格式补到新插入的文本上
    const pending = pendingRef.current;
    const inserted = nextText.length - prev.text.length;
    if (pending.length > 0 && inserted > 0) {
      for (const type of pending) {
        next = addMark(next, range.start, range.start + inserted, type);
      }
    }

    const caret = Math.max(0, Math.min(node.selectionStart, nextText.length));
    commit(next, { start: caret, end: Math.max(caret, Math.min(node.selectionEnd, nextText.length)) });
  }, [commit]);

  /** 撤销。 */
  const undo = useCallback(() => {
    const entry = undoRef.current.pop();
    if (entry === undefined) return;
    redoRef.current.push({ doc: docRef.current, sel: selRef.current });
    commit(entry.doc, entry.sel, { history: false });
    setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });
  }, [commit]);

  /** 重做。 */
  const redo = useCallback(() => {
    const entry = redoRef.current.pop();
    if (entry === undefined) return;
    undoRef.current.push({ doc: docRef.current, sel: selRef.current });
    commit(entry.doc, entry.sel, { history: false });
    setHistoryDepth({ undo: undoRef.current.length, redo: redoRef.current.length });
  }, [commit]);

  /** 执行命令。 */
  const run = useCallback(
    (command: EditorCommand) => {
      const node = textareaRef.current;
      const current = docRef.current;
      const raw = node === null ? selRef.current : { start: node.selectionStart, end: node.selectionEnd };
      const start = Math.max(0, Math.min(raw.start, current.text.length));
      const end = Math.max(start, Math.min(raw.end, current.text.length));

      if (command === 'undo') {
        undo();
        return;
      }
      if (command === 'redo') {
        redo();
        return;
      }

      const markType = MARK_COMMANDS[command];
      if (markType !== undefined) {
        if (end > start) {
          commit(toggleMark(current, start, end, markType), { start, end });
          return;
        }
        // 折叠选区：不立即改文档，只把格式挂起，等用户打字时生效
        pendingRef.current = pendingRef.current.includes(markType)
          ? pendingRef.current.filter((type) => type !== markType)
          : [...pendingRef.current, markType];
        setSelectionState({ start, end });
        return;
      }

      const blockType = BLOCK_COMMANDS[command];
      if (blockType !== undefined) {
        commit(toggleBlock(current, start, end, blockType), { start, end });
      }
    },
    [commit, redo, undo],
  );

  /** 查询激活态。 */
  const isActive = useCallback((command: EditorCommand) => {
    const current = docRef.current;
    const node = textareaRef.current;
    const raw = node === null ? selRef.current : { start: node.selectionStart, end: node.selectionEnd };
    const start = Math.max(0, Math.min(raw.start, current.text.length));
    const end = Math.max(start, Math.min(raw.end, current.text.length));

    const markType = MARK_COMMANDS[command];
    if (markType !== undefined) {
      if (end > start) return isMarkedRange(current, start, end, markType);
      if (pendingRef.current.includes(markType)) return true;
      return hasMarkAt(current, start, markType);
    }

    const blockType = BLOCK_COMMANDS[command];
    if (blockType !== undefined) {
      return linesInRange(current.text, start, end).every(
        (line) => (current.blocks[line] ?? 'p') === blockType,
      );
    }
    return false;
  }, []);

  /** 对外契约。 */
  const adapter = useMemo<EditorAdapter>(
    () => ({
      getMountNode: () => textareaRef.current,
      getHTML: () => toHtml(docRef.current),
      getText: () => docRef.current.text,
      setHTML: (html: string) => {
        const next = fromHtml(html);
        undoRef.current = [];
        redoRef.current = [];
        pendingRef.current = [];
        commit(next, { start: next.text.length, end: next.text.length }, { history: false });
      },
      run,
      isActive,
      focus: () => {
        textareaRef.current?.focus();
      },
      capabilities: { image: false, markdown: false },
    }),
    [commit, isActive, run],
  );

  const setSelection = useCallback(
    (start: number, end: number) => {
      const text = docRef.current.text;
      const from = Math.max(0, Math.min(start, text.length));
      const to = Math.max(from, Math.min(end, text.length));
      const next = { start: from, end: to };
      selRef.current = next;
      setSelectionState(next);
      writeTextarea(text, next);
    },
    [writeTextarea],
  );

  const focusAt = useCallback(
    (pos: number) => {
      const node = textareaRef.current;
      if (node === null) return;
      node.focus();
      setSelection(pos, pos);
    },
    [setSelection],
  );

  // 原生事件接管：输入、输入法、选区、粘贴、撤销快捷键
  useEffect(() => {
    const node = textareaRef.current;
    if (node === null) return;

    const handleInput = (): void => {
      if (composingRef.current) return;
      syncFromTextarea();
    };
    const handleSelection = (): void => {
      const next = { start: node.selectionStart, end: node.selectionEnd };
      if (next.start === selRef.current.start && next.end === selRef.current.end) return;
      selRef.current = next;
      setSelectionState(next);
      pendingRef.current = [];
    };
    const handleCompositionStart = (): void => {
      composingRef.current = true;
    };
    const handleCompositionEnd = (): void => {
      composingRef.current = false;
      syncFromTextarea();
    };
    const handlePaste = (event: ClipboardEvent): void => {
      const html = event.clipboardData?.getData('text/html') ?? '';
      if (html.trim().length === 0) return;
      event.preventDefault();
      const fragment = fromHtml(html);
      if (fragment.text.length === 0) return;
      const current = docRef.current;
      const start = Math.min(node.selectionStart, current.text.length);
      const end = Math.max(start, Math.min(node.selectionEnd, current.text.length));
      const next = insertDoc(current, start, end, fragment);
      const caret = start + fragment.text.length;
      commit(next, { start: caret, end: caret });
      pendingRef.current = [];
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undo();
        return;
      }
      // redo：Windows Ctrl+Shift+Z / Ctrl+Y，Mac Cmd+Shift+Z（metaKey 已在 mod 中并入）
      if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        redo();
      }
    };

    node.addEventListener('input', handleInput);
    node.addEventListener('select', handleSelection);
    node.addEventListener('click', handleSelection);
    node.addEventListener('keyup', handleSelection);
    node.addEventListener('compositionstart', handleCompositionStart);
    node.addEventListener('compositionend', handleCompositionEnd);
    node.addEventListener('paste', handlePaste);
    node.addEventListener('keydown', handleKeyDown);
    return () => {
      node.removeEventListener('input', handleInput);
      node.removeEventListener('select', handleSelection);
      node.removeEventListener('click', handleSelection);
      node.removeEventListener('keyup', handleSelection);
      node.removeEventListener('compositionstart', handleCompositionStart);
      node.removeEventListener('compositionend', handleCompositionEnd);
      node.removeEventListener('paste', handlePaste);
      node.removeEventListener('keydown', handleKeyDown);
    };
  }, [commit, redo, syncFromTextarea, undo]);

  // 外部（父组件）可能在挂载后才给 initialHtml，这里保证首次有内容时写进去
  useEffect(() => {
    const node = textareaRef.current;
    if (node === null) return;
    if (node.value !== docRef.current.text) {
      writeTextarea(docRef.current.text, selRef.current);
    }
  }, [doc.text, writeTextarea]);

  return {
    textareaRef,
    doc,
    selection,
    canUndo: historyDepth.undo > 0,
    canRedo: historyDepth.redo > 0,
    historyDepth,
    adapter,
    setSelection,
    focusAt,
  };
}

/** 位置处的块类型（供渲染层决定行首标记）。 */
export { blockAt };
