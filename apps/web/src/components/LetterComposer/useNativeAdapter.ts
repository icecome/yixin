/**
 * 自写编辑器内核：contenteditable + execCommand。
 *
 * 为什么自写而不是直接上 Tiptap：
 * - 当前只有 8 个格式按钮，Tiptap 最小配置 +115 KB gzip，收益不匹配；
 * - 通过 EditorAdapter 隔离后，未来换内核不需要改页面组件。
 *
 * 已处理的两个既有缺陷：
 * - 回车分段：显式设置 defaultParagraphSeparator = 'p'，避免 Chrome 产出 <div>；
 * - 粘贴清洗：拦截 paste，只保留白名单标签与纯文本换行。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { EditorAdapter, EditorCommand } from './types';

/** execCommand 映射（仅自写内核使用）。 */
const COMMAND_MAP: Record<EditorCommand, { command: string; value?: string }> = {
  bold: { command: 'bold' },
  italic: { command: 'italic' },
  underline: { command: 'underline' },
  bulletList: { command: 'insertUnorderedList' },
  orderedList: { command: 'insertOrderedList' },
  blockquote: { command: 'formatBlock', value: 'blockquote' },
  undo: { command: 'undo' },
  redo: { command: 'redo' },
};

/** 粘贴时允许保留的标签（与服务端 ALLOWED_TAGS 对齐）。 */
const PASTE_ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'blockquote', 'a',
]);

/**
 * 清洗粘贴内容：只保留白名单标签，其余标签剥成文本，丢弃所有属性（链接 href 除外）。
 */
export function sanitizePastedHtml(raw: string): string {
  const withoutDangerous = raw
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '');

  return withoutDangerous.replace(
    /<\/?([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g,
    (match, tagRaw: string, attrRaw: string) => {
      const tag = tagRaw.toLowerCase();
      if (!PASTE_ALLOWED_TAGS.has(tag)) return '';
      if (match.startsWith('</')) return `</${tag}>`;
      if (tag !== 'a') return `<${tag}>`;
      const href = /href\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrRaw);
      const value = (href?.[2] ?? href?.[3] ?? '').trim();
      if (!/^(https?:|mailto:|\/)/i.test(value)) return '<a>';
      return `<a href="${value.replace(/"/g, '&quot;')}">`;
    },
  );
}

/** 纯文本转 HTML：按行拆段，空行转 `<br>`。 */
export function textToHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line.length > 0
        ? `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
        : '<p><br></p>',
    )
    .join('');
}

export interface NativeAdapterOptions {
  /** 内容变化回调（内部通过 ref 持有，避免每次渲染重建适配器） */
  onChange: (payload: { html: string; text: string }) => void;
}

/**
 * 创建自写内核适配器。
 *
 * 返回 ref 与 adapter：ref 挂到 contenteditable 容器，adapter 交给工具栏使用。
 * adapter 用 useMemo 固定引用，避免下游 effect 因引用变化反复重建监听。
 */
export function useNativeAdapter(options: NativeAdapterOptions): {
  ref: React.RefObject<HTMLDivElement>;
  adapter: EditorAdapter;
} {
  const ref = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(options.onChange);
  onChangeRef.current = options.onChange;

  /**
   * 读取当前内容并上报。
   *
   * text 用 innerText 优先、textContent 兜底：innerText 依赖布局，
   * jsdom 等无布局环境返回 undefined，直接取会让调用方拿到 undefined。
   */
  const emitChange = useCallback(() => {
    const node = ref.current;
    if (node === null) return;
    onChangeRef.current({
      html: node.innerHTML,
      text: node.innerText ?? node.textContent ?? '',
    });
  }, []);

  /**
   * 回车产生 `<p>` 而不是 `<div>`。
   *
   * 为什么需要：Chrome 的 contenteditable 默认用 `<div>` 分段，
   * 而服务端 ALLOWED_TAGS 不含 div，会导致段落结构在入库时被剥掉。
   * defaultParagraphSeparator 是 document 级设置，在挂载时设一次即可。
   */
  useEffect(() => {
    if (document.queryCommandSupported?.('defaultParagraphSeparator') === true) {
      document.execCommand('defaultParagraphSeparator', false, 'p');
    }
  }, []);

  /** 粘贴清洗：拦截默认粘贴，写入清洗后的 HTML。 */
  useEffect(() => {
    const node = ref.current;
    if (node === null) return;

    const handlePaste = (event: ClipboardEvent): void => {
      const html = event.clipboardData?.getData('text/html') ?? '';
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (html.length === 0 && text.length === 0) return;
      event.preventDefault();
      const cleaned = html.length > 0 ? sanitizePastedHtml(html) : textToHtml(text);
      document.execCommand('insertHTML', false, cleaned);
      emitChange();
    };

    node.addEventListener('paste', handlePaste);
    return () => node.removeEventListener('paste', handlePaste);
  }, [emitChange]);

  const adapter = useMemo<EditorAdapter>(
    () => ({
      getMountNode: () => ref.current,
      getHTML: () => ref.current?.innerHTML ?? '',
      getText: () => ref.current?.innerText ?? ref.current?.textContent ?? '',
      setHTML: (html: string) => {
        const node = ref.current;
        if (node === null) return;
        node.innerHTML = html;
        emitChange();
      },
      run: (command: EditorCommand) => {
        const node = ref.current;
        if (node === null) return;
        node.focus();
        const mapped = COMMAND_MAP[command];
        document.execCommand(mapped.command, false, mapped.value);
        emitChange();
      },
      isActive: (command: EditorCommand): boolean => {
        const mapped = COMMAND_MAP[command];
        if (mapped.command === 'formatBlock') {
          return document.queryCommandValue('formatBlock').toLowerCase() === (mapped.value ?? '');
        }
        return document.queryCommandState(mapped.command);
      },
      focus: () => ref.current?.focus(),
      capabilities: { image: false, markdown: false },
    }),
    [emitChange],
  );

  return { ref, adapter };
}
