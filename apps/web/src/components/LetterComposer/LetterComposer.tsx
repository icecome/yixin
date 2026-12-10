/**
 * LetterComposer：写作视图（工具栏 + 信纸 + 正文 + 翻页）。
 *
 * ═══ 写作页的定位 ═══
 * 写作页只提供「落笔时的观感」：纸、界栏、字。
 * 落款、日期、附件、寄往地址属于成品信息，放在预览视图（LetterPaper）。
 *
 * ═══ 纸面与界栏怎么对齐 ═══
 * 纸张高度由 fitSheet 取整到「上下留白 + 行数 × 行距」，
 * 界栏线按行距重复绘制，起点就是内容区上边界。
 * 正文 line-height 严格等于行距，因此第 N 行文字永远落在第 N 条界栏里。
 *
 * ═══ 翻页为什么不按 HTML 切 ═══
 * contenteditable 一旦被切成多段，跨页选区、撤销栈、光标都会失效。
 * 这里保持完整一份 DOM，用「固定视口 + 按行距整数倍滚动」实现翻页：
 * 步长 = 行距 × 每页可见行数，永远是整数行，不会滚出半行。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { countChars } from '../../lib/format';
import {
  DEFAULT_PAPER_ID,
  fitSheet,
  FRAME_WIDTH,
  getPaper,
  LETTER_FONT_SIZE_PX,
  type Sheet,
} from '../../lib/paper-preset';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import type { LetterSize } from '../../features/letter-font/use-letter-size';
import { TOOLS, ToolGlyph } from './tools';
import { useNativeAdapter } from './useNativeAdapter';
import type { LetterComposerProps } from './types';
import styles from './LetterComposer.module.css';

/** 未传 size 时的回落纸面（行距 36，24 行）。 */
const FALLBACK_SHEET = fitSheet(620, 19);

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
  size,
  onSizeChange,
}: LetterComposerProps) {
  const { ref, adapter } = useNativeAdapter({ onChange });

  const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
  const bodyPx = LETTER_FONT_SIZE_PX[letterSize];

  // 一个汉字的实际步进：横排 = 字号；竖排由字体竖排度量决定（≠ 字号）
  const charAdvance = useCharAdvance(bodyPx, letterLayout, 'var(--font-letter)');

  // 纸面规格：父级给了 size 就用父级的（写作/预览共用同一张纸），否则自己量
  const measured = useSheetSize(bodyPx, letterLayout, charAdvance);
  // 只把高度交给 fitSheet：宽度由高度按比例派生，行数才是整数。
  // 若把「已算好的宽度」当 maxWidth 传进来，高度会被宽度反推，
  // 行数就不再整除，每页累积几像素，翻到后面文字与界栏线错位。
  const sheet: Sheet =
    size === undefined
      ? measured.sheet
      : fitSheet(size.height, bodyPx, letterLayout, charAdvance);
  const slotRef = measured.slotRef;

  /** 纸面与界栏参数以 CSS 变量下发。 */
  const sheetStyle: React.CSSProperties = {
    '--sheet-width': `${sheet.width}px`,
    '--sheet-height': `${sheet.height}px`,
    '--sheet-pad-x': `${sheet.padX}px`,
    '--sheet-pad-y': `${sheet.padY}px`,
    '--rule-pitch': `${sheet.pitch}px`,
    // 界栏画「行边界线」：从内容区顶端起，每 pitch 一条，共 lines + 1 条。
    // 多留 1px 是为了让最后一条边界线落在 extent 之内，否则会被裁掉。
    '--rule-extent': `${sheet.lines * sheet.pitch + 1}px`,
    // 正文区沿书写轴取「整行 / 整列」：标题恒占 1 行（1 列）。
    // 内容区尺寸通常不是行距的整数倍，若让正文区 flex 撑满，
    // 最后一行会被截掉一半——余量留作纸底空白，更接近真实信笺。
    // 正文区沿书写轴取「整行 / 整列」，横轴取「整字 / 整列」：
    // 只要宽度多出 1px，最后一字就会被挤到下一行，表现为「每隔一行少一个字」。
    // 正文区填满框内，只扣掉标题占的那一行 / 一列
    '--editor-height': `${letterLayout === 'vertical' ? sheet.inkHeight : sheet.inkHeight - sheet.pitch}px`,
    '--editor-width': `${letterLayout === 'vertical' ? sheet.inkWidth - sheet.pitch : sheet.inkWidth}px`,
    // 框线内缩：纸边到框线的距离，界栏与文字都从框线内侧起算
    '--frame-inset-x': `${sheet.frameInsetX}px`,
    '--frame-inset-y': `${sheet.frameInsetY}px`,
    // 外框比界栏粗：信笺的框线总是比内线醒目
    '--frame-width': `${FRAME_WIDTH}px`,
    // 每字步进：由框内宽度 / 每行字数算出，保证每字等宽
    '--char-step': `${sheet.charStep}px`,
    '--rule-color': paper.tint,
    '--sheet-bg': paper.bgColor,
    '--letter-body-size': `${bodyPx}px`,
  } as React.CSSProperties;

  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const [charCount, setCharCount] = useState(0);
  const seededRef = useRef(false);

  /** 编辑区翻页状态。 */
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  /** 翻页步长（= 编辑区可见行数 × 行距），按行对齐，不会滚出半行。 */
  const pageStepRef = useRef(0);

  /** 重算总页数与当前页。竖排走水平轴，横排走垂直轴。 */
  const recalcPages = useCallback(() => {
    const node = ref.current;
    if (node === null) return;
    const vertical = letterLayout === 'vertical';
    const visible = vertical ? node.clientWidth : node.clientHeight;
    const scrollable = vertical ? node.scrollWidth : node.scrollHeight;
    if (visible <= 0) return;

    // 可见行数取整到行，步长 = 行数 × 行距，保证每次翻页都对齐界栏
    const visibleLines = Math.max(1, Math.floor(visible / sheet.pitch));
    pageStepRef.current = visibleLines * sheet.pitch;

    const total = Math.max(1, Math.ceil(scrollable / pageStepRef.current));
    setPageCount(total);
    const position = Math.abs(vertical ? node.scrollLeft : node.scrollTop);
    setPageIndex(Math.min(Math.round(position / pageStepRef.current), total - 1));
  }, [ref, letterLayout, sheet.pitch]);

  /** 翻到指定页：竖排用负的 scrollLeft（vertical-rl 的溢出在左侧）。 */
  const goToPage = useCallback(
    (target: number) => {
      const node = ref.current;
      if (node === null) return;
      const vertical = letterLayout === 'vertical';
      const step = pageStepRef.current > 0 ? pageStepRef.current : sheet.pitch;
      const clamped = Math.max(0, Math.min(target, pageCount - 1));
      if (vertical) {
        node.scrollLeft = -clamped * step;
      } else {
        node.scrollTop = clamped * step;
      }
      setPageIndex(clamped);
    },
    [pageCount, ref, letterLayout, sheet.pitch],
  );

  /** 初次挂载时写入初始内容（回信引用 / 草稿恢复）。 */
  useEffect(() => {
    if (seededRef.current) return;
    if (initialHtml === undefined || initialHtml.length === 0) return;
    seededRef.current = true;
    adapter.setHTML(initialHtml);
  }, [adapter, initialHtml]);

  /** 把纸面尺寸回传给父级，供预览视图复用。 */
  useEffect(() => {
    if (onSizeChange === undefined) return;
    onSizeChange({ width: sheet.width, height: sheet.height, padX: sheet.padX, padY: sheet.padY });
  }, [onSizeChange, sheet.width, sheet.height, sheet.padX, sheet.padY]);

  /** 初次挂载与版式 / 纸张 / 字号变化后重算页数。 */
  useEffect(() => {
    recalcPages();
  }, [recalcPages, letterLayout, paperId, letterSize, sheet.width, sheet.height, sheet.pitch]);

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
    <section className={styles.shell} style={sheetStyle} aria-label="正文编辑器">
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

      {/* 槽位：flex:1 吃满剩余高度，纸张高度由它决定 */}
      <div className={styles.slot} ref={slotRef}>
        <div className={styles.paper} data-layout={letterLayout} data-frame={paper.frame}>
          {/* 标题占一行：横排是首行，竖排是右起首列 */}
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
      </div>

      {bodyError !== undefined ? (
        <p className={styles.error} id="body-error" role="alert">
          {bodyError}
        </p>
      ) : null}

      {/* 翻页器常驻：按页数条件渲染会让它出现/消失，
          纸高随之跳变（实测 1015 → 981），纸张宽度也跟着缩水。
          只有一页时禁用两个按钮即可，布局保持恒定。 */}
      {(
        <nav className={styles.pager} aria-label="编辑区翻页">
          <button
            type="button"
            className={styles.pagerButton}
            disabled={pageIndex === 0 || pageCount <= 1}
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
            disabled={pageCount <= 1 || pageIndex >= pageCount - 1}
            onClick={() => goToPage(pageIndex + 1)}
          >
            下一页
          </button>
        </nav>
      )}

      {/* 字数与网格：只给屏幕阅读器与测试用，界面上的字数在侧栏 */}
      <span className="visually-hidden" data-char-count>
        {charCount} 字 · {sheet.lines} {letterLayout === 'vertical' ? '列' : '行'} × {sheet.perLine} 字
      </span>
    </section>
  );
}
