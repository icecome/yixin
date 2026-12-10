/**
 * LetterComposer：信件正文编辑器（工具栏 + 标题 + 正文 + 字数）。
 *
 * 架构：本组件只依赖 `EditorAdapter` 接口，不直接接触 contenteditable 或 execCommand。
 * 换内核（如 Tiptap）时，替换 `useNativeAdapter` 为 `useTiptapAdapter`，本文件不动。
 *
 * 焦点策略：编辑区不画 outline 环（会干扰阅读），改用彩色光标 + 标题下划线变色。
 * 字数策略：不限制输入，只展示；超长由后端分段存储。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { countChars } from '../../lib/format';
import { PAPER_SIZE, getPaper, linePitch } from '../../lib/paper-preset';
import type { LetterLayout } from '../../features/letter-font/use-letter-layout';
import type { LetterSize } from '../../features/letter-font/use-letter-size';
import { TOOLS, ToolGlyph } from './tools';
import { useNativeAdapter } from './useNativeAdapter';
import type { LetterComposerProps } from './types';
import styles from './LetterComposer.module.css';

/**
 * 信件编辑器。
 */
export function LetterComposer({
  title,
  onTitleChange,
  onChange,
  initialHtml,
  bodyError,
  disabled = false,
  letterSize = 'md',
  letterLayout = 'horizontal',
  paperId,
}: LetterComposerProps) {
  const { ref, adapter } = useNativeAdapter({ onChange });

  // 纸张尺寸与界栏间距：与 LetterPaper 同一套变量，保证「写」与「看」一致
  const paper = getPaper(paperId ?? 'red-8');
  const size = PAPER_SIZE[letterLayout];
  const paperStyle: React.CSSProperties = {
    '--sheet-width': `${size.width}px`,
    '--sheet-height': `${size.height}px`,
    '--sheet-pad-x': `${size.padX}px`,
    '--sheet-pad-y': `${size.padY}px`,
    '--rule-pitch': `${linePitch(paper, letterLayout)}px`,
    '--rule-color': paper.lineColor,
    '--sheet-bg': paper.bgColor,
  } as React.CSSProperties;

  const contentClass = [
    styles.content,
    paper.frame === 'double' ? styles.frameDouble : '',
    paper.hideLines === true ? styles.noLines : '',
  ]
    .filter((name) => name.length > 0)
    .join(' ');
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const [charCount, setCharCount] = useState(0);
  const seededRef = useRef(false);

  /**
   * 编辑区翻页。
   *
   * 为什么不做「按页切 HTML」：contenteditable 一旦被切成多段，
   * 跨页的选区、撤销栈、光标都会失效，用户打字时可能丢字。
   * 改用「固定视口 + 按页滚动」：内容仍是完整一份 DOM，
   * 只是滚动位置按「编辑区实际可见高度」对齐，视觉上就是一页页翻。
   *
   * 页高必须读 editor 的 clientHeight，不能用纸张内容区高度：
   * 标题占了一部分内容区，用全高会跳过第一页的最后一行。
   */
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  /** 编辑区实际可见高度（扣掉标题后），翻页步长以此为准。 */
  const pageHeightRef = useRef(0);

  /** 重算总页数与当前页。 */
  const recalcPages = useCallback(() => {
    const node = ref.current;
    if (node === null) return;
    const visible = node.clientHeight;
    if (visible <= 0) return;
    pageHeightRef.current = visible;
    const total = Math.max(1, Math.ceil(node.scrollHeight / visible));
    setPageCount(total);
    const current = Math.round(node.scrollTop / visible);
    setPageIndex(Math.min(current, total - 1));
  }, [ref]);

  /** 翻到指定页：滚动位置 = 页序号 × 可见高度。 */
  const goToPage = useCallback(
    (target: number) => {
      const node = ref.current;
      if (node === null) return;
      const step = pageHeightRef.current > 0 ? pageHeightRef.current : node.clientHeight;
      const clamped = Math.max(0, Math.min(target, pageCount - 1));
      node.scrollTop = clamped * step;
      setPageIndex(clamped);
    },
    [pageCount, ref],
  );

  /** 初次挂载时写入初始内容（回信引用 / 草稿恢复）。 */
  useEffect(() => {
    if (seededRef.current) return;
    if (initialHtml === undefined || initialHtml.length === 0) return;
    seededRef.current = true;
    adapter.setHTML(initialHtml);
  }, [adapter, initialHtml]);

  /** 初次挂载与版式/纸张变化后重算页数。 */
  useEffect(() => {
    recalcPages();
  }, [recalcPages, letterLayout, paperId, letterSize]);

  /** 选区变化时同步工具栏按下态。 */
  useEffect(() => {
    const sync = (): void => {
      const next: Record<string, boolean> = {};
      for (const tool of TOOLS) {
        if (tool.toggle !== true) continue;
        next[tool.id] = adapter.isActive(tool.id);
      }
      setPressed(next);
    };
    document.addEventListener('selectionchange', sync);
    return () => document.removeEventListener('selectionchange', sync);
  }, [adapter]);

  /** 内容变化：更新字数（不设上限）。 */
  const handleInput = useCallback(
    (event: React.FormEvent<HTMLDivElement>) => {
      const node = event.currentTarget;
      const html = node.innerHTML;
      // innerText 依赖布局，jsdom 等无布局环境返回 undefined
      const text = node.innerText ?? node.textContent ?? '';
      setCharCount(countChars(text));
      onChange({ html, text });
      recalcPages();
    },
    [onChange, recalcPages],
  );

  const tools = useMemo(
    () => TOOLS.filter((tool) => tool.isAvailable === undefined || tool.isAvailable(adapter.capabilities)),
    [adapter.capabilities],
  );

  return (
    <section className={styles.shell} style={paperStyle} aria-label="正文编辑器">
      <div className={styles.toolbar} role="toolbar" aria-label="正文编辑工具栏">
        {tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className={styles.toolButton}
            aria-label={tool.label}
            aria-pressed={tool.toggle === true ? pressed[tool.id] === true : undefined}
            title={tool.label}
            disabled={disabled}
            onClick={() => adapter.run(tool.id)}
          >
            <ToolGlyph glyph={tool.glyph} />
          </button>
        ))}
      </div>

      <div className={contentClass}>
        {/* 标题在纸张内：横排是首行，竖排是右起首列。
            与 LetterPaper 的位置完全一致——写的时候看到的就是寄出去的样子。 */}
        <div className={styles.titleWrap}>
          <label className="visually-hidden" htmlFor="letter-title">
            标题（选填）
          </label>
          <input
            id="letter-title"
            className={styles.titleInput}
            value={title}
            maxLength={100}
            placeholder="标题（选填）"
            disabled={disabled}
            onChange={(event) => onTitleChange(event.target.value)}
          />
        </div>

        <div
          ref={ref}
          className={styles.editor}
          contentEditable={!disabled}
          role="textbox"
          aria-multiline="true"
          aria-label="信件正文"
          aria-describedby={bodyError !== undefined ? 'body-error' : undefined}
          data-placeholder="写下您想说的话…"
          onInput={handleInput}
          onScroll={recalcPages}
          suppressContentEditableWarning
        />
      </div>

      <div className={styles.footer}>
        <span className={styles.count}>{charCount} 字</span>
        {bodyError !== undefined ? (
          <span className={styles.error} id="body-error" role="alert">
            {bodyError}
          </span>
        ) : null}
      </div>

      {/* 编辑区翻页：内容超过一页时出现 */}
      {pageCount > 1 ? (
        <nav className={styles.pager} aria-label="编辑区翻页">
          <button
            type="button"
            className={styles.pagerButton}
            disabled={pageIndex === 0}
            onClick={() => goToPage(pageIndex - 1)}
          >
            上一页
          </button>
          <span className={styles.pagerInfo} aria-live="polite">
            第 {pageIndex + 1} 页 / 共 {pageCount} 页
          </span>
          <button
            type="button"
            className={styles.pagerButton}
            disabled={pageIndex >= pageCount - 1}
            onClick={() => goToPage(pageIndex + 1)}
          >
            下一页
          </button>
        </nav>
      ) : null}
    </section>
  );
}
