/**
 * MarkdownEditor：写作区的普通 Markdown 纯文本编辑器。
 *
 * - 一个受控与否都无关紧要的 textarea 承接全部输入（浏览器原生排版、换行、选区、输入法）；
 * - 工具栏按钮直接改写 Markdown 源文本（**粗体**、_斜体_、<u>下划线</u>、- 列表、1. 列表、> 引用）；
 * - 不接收纸张网格的任何尺寸变量，字号 / 行高只是可读的写作排版参数。
 */
import { useEffect } from 'react';

import type { EditorAdapter, EditorChangePayload, EditorCommand, ToolDefinition } from './types';
import { TOOLS, ToolGlyph } from './tools';
import { useTextAdapter } from './markdown-editor';
import styles from './MarkdownEditor.module.css';

export interface MarkdownEditorProps {
  /** 初始 HTML（草稿 / 回信引文） */
  initialHtml?: string;
  /** 内容变化回调 */
  onChange: (payload: EditorChangePayload) => void;
  /** 工具栏是否可用 */
  disabled?: boolean;
  /** 正文错误（显示在输入框下方） */
  bodyError?: string;
  /** 字号 px */
  fontSize: number;
  /** 行距倍数 */
  lineHeight: number;
  /** 在页面顶栏（隐藏自带工具栏）时暴露适配器 */
  hideToolbar?: boolean;
  onAdapterReady?: (adapter: EditorAdapter | null) => void;
  /** 撤销 / 重做可用性变化 */
  onHistoryChange?: (depth: { undo: number; redo: number }) => void;
  /** 字数变化 */
  onCharCount?: (count: number) => void;
  /** 挂载后是否把焦点放进正文 */
  autoFocus?: boolean;
  /** 正文 textarea 的滚动容器（自绘滚动条挂在它上面） */
  textareaRef?: React.MutableRefObject<HTMLTextAreaElement | null>;
}

const TOGGLE_IDS: EditorCommand[] = [
  'bold',
  'italic',
  'underline',
  'bulletList',
  'orderedList',
  'blockquote',
];

export function MarkdownEditor({
  initialHtml,
  onChange,
  disabled = false,
  bodyError,
  fontSize,
  lineHeight,
  hideToolbar = false,
  onAdapterReady,
  onHistoryChange,
  onCharCount,
  autoFocus = false,
  textareaRef: externalTextareaRef,
}: MarkdownEditorProps) {
  const { textareaRef, value, canUndo, canRedo, handleChange, adapter } = useTextAdapter({
    onChange,
    initialHtml,
    autoFocus,
  });

  useEffect(() => {
    if (externalTextareaRef === undefined) return;
    externalTextareaRef.current = textareaRef.current;
    return () => {
      externalTextareaRef.current = null;
    };
  }, [externalTextareaRef, textareaRef]);

  useEffect(() => {
    if (hideToolbar !== true || onAdapterReady === undefined) return;
    onAdapterReady(adapter);
    return () => onAdapterReady(null);
  }, [hideToolbar, onAdapterReady, adapter]);

  useEffect(() => {
    onHistoryChange?.({ undo: canUndo ? 1 : 0, redo: canRedo ? 1 : 0 });
  }, [canUndo, canRedo, onHistoryChange]);

  useEffect(() => {
    onCharCount?.(Array.from(value).length);
  }, [value, onCharCount]);

  const tools = TOOLS.filter((tool) => tool.isAvailable === undefined || tool.isAvailable(adapter.capabilities));

  return (
    <div className={styles.root} data-markdown-editor>
      {hideToolbar ? null : (
        <div className={styles.toolbar} role="toolbar" aria-label="正文编辑工具栏">
          {tools.map((tool: ToolDefinition) => {
            const active = TOGGLE_IDS.includes(tool.id) ? adapter.isActive(tool.id) : undefined;
            return (
              <button
                key={tool.id}
                type="button"
                className={styles.toolButton}
                aria-label={tool.label}
                aria-pressed={tool.toggle === true ? active === true : undefined}
                title={tool.label}
                disabled={disabled}
                // 按下按钮不抢走 textarea 焦点，选区保持可见
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => adapter.run(tool.id)}
              >
                <ToolGlyph glyph={tool.glyph} />
              </button>
            );
          })}
        </div>
      )}

      <div className={styles.paper}>
        <textarea
          ref={textareaRef as React.RefObject<HTMLTextAreaElement>}
          className={styles.textarea}
          value={value}
          onChange={handleChange}
          disabled={disabled}
          placeholder="写下您想说的话…"
          aria-label="信件正文"
          aria-invalid={bodyError !== undefined ? true : undefined}
          aria-describedby={bodyError !== undefined ? 'body-error' : undefined}
          spellCheck={false}
          style={{
            fontSize: `${fontSize}px`,
            lineHeight: lineHeight,
          }}
        />
      </div>

      {bodyError !== undefined ? (
        <p className={styles.error} id="body-error" role="alert">
          {bodyError}
        </p>
      ) : null}
    </div>
  );
}
