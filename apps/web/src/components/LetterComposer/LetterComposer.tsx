/**
 * LetterComposer：写作视图（工具栏 + 信纸 + 正文 + 翻页）。
 *
 * ═══ 写作页的定位 ═══
 * 写作页只提供「落笔时的观感」：纸、界栏、字。
 * 落款、日期、附件、寄往地址属于成品信息，放在预览视图（LetterPaper）。
 *
 * ═══ 内核为什么不用 contenteditable ═══
 * contenteditable 的 DOM 由浏览器维护，换行会产出 <div>/<br>/<p> 混排，
 * 且跨视图重建 DOM 会丢撤销栈。这里改由隐藏 textarea 承接全部输入，
 * 可见层按纸张网格自绘（GridEditor）：每行字数、行高、光标位置都可精确计算，
 * 分页只按行数切，不依赖浏览器换行。
 *
 * ═══ 纸面与界栏怎么对齐 ═══
 * 纸张高度由 fitSheet 取整到「上下留白 + 行数 × 行距」，
 * 界栏线按行距重复绘制，起点就是内容区上边界。
 * 网格行高严格等于行距，因此第 N 行文字永远落在第 N 条界栏里。
 *
 * ═══ 翻页为什么不按内容切 ═══
 * 保持完整一份网格，用「固定视口 + 按行距整数倍滚动」实现翻页：
 * 步长 = 行距 × 每页可见行数，永远是整数行，不会滚出半行。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { countChars } from '../../lib/format';
import {
  DEFAULT_PAPER_ID,
  fitFreeSheet,
  fitSheet,
  FRAME_GAP,
  FRAME_INNER,
  FRAME_WIDTH,
  getPaper,
  RULE_WIDTH,
  ruleExtentOf,
  type Sheet,
} from '../../lib/paper-preset';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import { DEFAULT_LETTER_SIZE } from '../../features/letter-font/use-letter-size';
import { DEFAULT_COLUMN_COUNT } from '../../features/letter-font/use-column-count';
import { DEFAULT_GAP_RATIO } from '../../lib/paper-preset';
import { TOOLS, ToolGlyph } from './tools';
import { GridEditor } from './GridEditor';
import { visualRows } from './doc';
import { useGridAdapter } from './useGridAdapter';
import type { EditorAdapter, EditorChangePayload, LetterComposerProps } from './types';
import styles from './LetterComposer.module.css';

/**
 * 信件编辑器。
 */
export function LetterComposer({
  onChange,
  initialHtml,
  bodyError,
  disabled = false,
  letterSize = DEFAULT_LETTER_SIZE,
  letterLayout = 'horizontal',
  columnCount = DEFAULT_COLUMN_COUNT,
  letterGap = DEFAULT_GAP_RATIO,
  paperId,
  size,
  onSizeChange,
  freeform = false,
  freeSpan,
  scrollContainer,
  onGridChange,
  compact = false,
  hideStrip = false,
  onAdapterReady,
  accent = false,
  onCharCount,
  onHistoryChange,
}: LetterComposerProps) {
  const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
  const bodyPx = letterSize;

  // 一个汉字的实际步进：横排 = 字号；竖排由字体竖排度量决定（≠ 字号）
  const charAdvance = useCharAdvance(bodyPx, letterLayout, 'var(--font-letter)');

  // 纸面规格：父级给了 size 就用父级的（写作/预览共用同一张纸），否则自己量。
  // 量的是「槽位在最近可滚动祖先（.appViewBody）里还剩多高」，不是视口高度：
  // 锁死视口后文档不滚，把顶栏算进可用空间会让纸张被高估、翻页器挤出可视区。
  const measured = useSheetSize(bodyPx, letterLayout, charAdvance);
  // 只把高度交给 fitSheet：宽度由高度按比例派生，行数才是整数。
  // 若把「已算好的宽度」当 maxWidth 传进来，高度会被宽度反推，
  // 行数就不再整除，每页累积几像素，翻到后面文字与界栏线错位。
  // 列数只在竖排生效：重新按 cols 推一次，宽高仍由同一个高度派生。
  //
  // 稿格模式（窗口化写作视图）走另一条内核：只由可用跨度推每行字数，
  // 没有纸高、没有行数上限、没有分页。两种模式共用同一个 Sheet 结构，
  // 下游（GridEditor / 光标几何）因此零分支。
  const paperSheet: Sheet = fitSheet(
    size?.height ?? measured.sheet.height,
    bodyPx,
    letterLayout,
    charAdvance,
    columnCount,
    paper.frame,
    letterGap,
  );
  const freeSheet: Sheet = useMemo(
    () =>
      fitFreeSheet(
        freeSpan ?? 0,
        bodyPx,
        letterLayout,
        charAdvance,
        columnCount,
        letterGap,
      ),
    [freeSpan, bodyPx, letterLayout, charAdvance, columnCount, letterGap],
  );
  const sheet: Sheet = freeform ? freeSheet : paperSheet;
  const slotRef = measured.slotRef;

  const [charCount, setCharCount] = useState(0);
  const seededRef = useRef(false);

  /** 内容变化：更新字数（不设上限）后转发给父级。 */
  const handleChange = useCallback(
    (payload: EditorChangePayload) => {
      setCharCount(countChars(payload.text));
      onChange(payload);
    },
    [onChange],
  );

  const { textareaRef, doc, selection, adapter, focusAt, setSelection, historyDepth } = useGridAdapter({
    onChange: handleChange,
    perLine: sheet.perLine,
  });

  // 撤销 / 重做可用性：每次历史栈深浅变化上报给页面标题栏的工具条
  useEffect(() => {
    onHistoryChange?.(historyDepth);
  }, [historyDepth, onHistoryChange]);

  useEffect(() => {
    if (onCharCount === undefined) return;
    onCharCount(charCount);
  }, [charCount, onCharCount]);

  /*
   * 滚动容器。
   *
   * 纸张模式：内部 .scroller 自持，翻页器按行距整数倍写 scrollTop。
   * 稿格模式：外部传入（写作窗口的 .canvas），本组件不再接管分页，
   *   只在上层测出「总行数 / 当前可见行」供状态条显示。
   * 两者用同一个 ref 变量，GridEditor 靠 ownScroll 区分是否挂载。
   */
  const innerScrollRef = useRef<HTMLElement | null>(null);
  const scrollRef = freeform ? (scrollContainer ?? innerScrollRef) : innerScrollRef;

  /** 纸面与界栏参数以 CSS 变量下发。 */
  const sheetStyle: React.CSSProperties = {
    '--sheet-width': `${sheet.width}px`,
    '--sheet-height': `${sheet.height}px`,
    '--rule-pitch': `${sheet.pitch}px`,
    // 界栏只画内部 N−1 条，末边界交给框线：
    // 旧版 extent = N×pitch 会画出第 N 条线，正好落在版心末端（框内缘），
    // 与外框 / 双线内框紧贴，表现为横排底边、竖排左边框多一条线。
    '--rule-extent': `${ruleExtentOf(sheet)}px`,
    // 正文区沿书写轴取「整行 / 整列」：inkWidth / inkHeight 已是纸面
    // 扣掉四边留白、框线与内衬后的纯版心网格尺寸，直接用即可。
    // 横轴取「整字」：只要宽度多出 1px，最后一字就会被挤到下一行。
    '--editor-height': `${sheet.inkHeight}px`,
    '--editor-width': `${sheet.inkWidth}px`,
    // 框线内缩：纸边到框线的距离，四边恒等（旧四边变量保留兼容）
    '--frame-inset': `${sheet.gutter}px`,
    '--frame-inset-top': `${sheet.frameInsetTop}px`,
    '--frame-inset-bottom': `${sheet.frameInsetBottom}px`,
    '--frame-inset-left': `${sheet.frameInsetLeft}px`,
    '--frame-inset-right': `${sheet.frameInsetRight}px`,
    // 几何预算按单线框算；双线框在 ::before 内部自行容纳，不挤压正文
    '--frame-band': `${sheet.frameBand}px`,
    // 外框比界栏粗：信笺的框线总是比内线醒目
    '--frame-width': `${FRAME_WIDTH}px`,
    // 双线内框宽 / 粗细框间隙 / 内部界栏线宽：与几何内核同口径下发
    '--frame-inner': `${FRAME_INNER}px`,
    '--frame-gap': `${FRAME_GAP}px`,
    '--rule-width': `${RULE_WIDTH}px`,
    // 版心内衬恒为 0：界栏网格原点贴住框内缘，首末行 / 列与中间等距
    '--content-padding': `${sheet.contentPadding}px`,
    // 版心居中偏移（沿书写轴）：pitch 量化后的余量均分到两端。
    // 只作用于书写轴的垂直方向，不影响每行字数；
    // 正文（.editor 的 justify-content: center）与界栏（background-position）
    // 各自消费同一个值，两者始终对齐。
    '--content-offset': `${sheet.contentOffset}px`,
    // 正方形字格：边长 = charStep，字在格内居中，光标完整覆盖一格
    '--cell-size': `${sheet.cellSize}px`,
    // 每字步进（= 字格边长）：由有效跨度 / 格数精确等分
    '--char-step': `${sheet.charStep}px`,
    // 字距补偿（横竖排统一）：charStep − 实测字宽，加到 letter-spacing
    '--letter-spacing': `${sheet.letterSpacing}px`,
    // 首字在字格内的居中偏移：letterSpacing / 2
    '--cell-lead': `${sheet.cellLead}px`,
    // 版心边缘到首字格的留白：首末字不贴框线
    '--edge-pad': `${sheet.edgePad}px`,
    // 实测字宽
    '--char-advance': `${charAdvance}px`,
    // 兼容旧字段：竖排字距 = 新字距补偿
    '--vertical-letter-spacing': `${sheet.verticalLetterSpacing}px`,
    '--rule-color': paper.tint,
    '--sheet-bg': paper.bgColor,
    '--letter-body-size': `${bodyPx}px`,
    // 墨色可由纸张预设覆盖（深色纸需要浅色字）；默认近黑。
    // 不用主题前景色：暗色主题下纸面仍是浅色，主题色会变成浅字浅纸。
    '--letter-ink': paper.ink ?? '#1a1a1a',
  } as React.CSSProperties;

  /** 编辑区翻页状态。 */
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  /** 翻页步长（= 编辑区可见行数 × 行距），按行对齐，不会滚出半行。 */
  const pageStepRef = useRef(0);

  /**
   * 全部视觉行数（写完的 + 未写的）。
   *
   * 稿格模式用它做状态条「第 N 行」与滚动位置恢复；纸张模式只用它判断
   * 「是否还有下一页」，所以两种模式共用一处计算，避免两份口径漂移。
   * `visualRows` 已把空段落、块边界都算成行，与 GridEditor 渲染同源。
   */
  const visualLineCount = useMemo(
    () => visualRows(doc, Math.max(1, sheet.perLine)).length,
    [doc, sheet.perLine],
  );

  /** 重算总页数与当前页。竖排走水平轴，横排走垂直轴。 */
  const recalcPages = useCallback(() => {
    const node = scrollRef.current;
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
  }, [letterLayout, sheet.pitch, scrollRef]);

  /**
   * 稿格模式的滚动位置报告：只看「滚了多远」，不分页。
   *
   * 为什么不复用 recalcPages：稿格的滚动物理量由内容高度决定，
   * 而内容高度又是行数 × pitch（行数 = 用户写了多少）。拿它做除数
   * 会得到「页数随字数增加」的假页数 —— 写作时根本没有页。
   * 这里只算出「顶部可见的是第几行」，交给状态条显示。
   */
  const [firstVisibleLine, setFirstVisibleLine] = useState(0);
  const reportScroll = useCallback(() => {
    const node = scrollRef.current;
    if (node === null) return;
    const vertical = letterLayout === 'vertical';
    const position = Math.abs(vertical ? node.scrollLeft : node.scrollTop);
    const line = Math.floor(position / Math.max(1, sheet.pitch));
    setFirstVisibleLine((prev) => (prev === line ? prev : line));
  }, [letterLayout, sheet.pitch, scrollRef]);

  const handleScroll = useCallback(() => {
    if (freeform) {
      reportScroll();
      return;
    }
    recalcPages();
  }, [freeform, reportScroll, recalcPages]);

  /** 翻到指定页：竖排用负的 scrollLeft（vertical-rl 的溢出在左侧）。 */
  const goToPage = useCallback(
    (target: number) => {
      const node = scrollRef.current;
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
    [pageCount, letterLayout, sheet.pitch, scrollRef],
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
    // 稿格模式没有「纸」，不能把稿格跨度当纸面尺寸传给预览：
    // 预览会据此画出一张 900×48 的畸形纸。预览改为自己量，见 LetterPaper。
    if (freeform) return;
    onSizeChange({ width: sheet.width, height: sheet.height });
  }, [onSizeChange, sheet.width, sheet.height, freeform]);

  /**
   * 稿格模式：把真实格距 / 字格步进 / 首字偏移回传给父级。
   *
   * 父级用它们画格纹背景（CSS 变量），本组件用它们排版与定位光标；
   * 量一次、传一次、两边共用同一组数，格纹与文字才不会逐格累积漂移。
   */
  const gridCallback = onGridChange;
  useEffect(() => {
    if (!freeform || gridCallback === undefined) return;
    gridCallback({ pitch: sheet.pitch, charStep: sheet.charStep, cellLead: sheet.cellLead });
  }, [freeform, gridCallback, sheet.pitch, sheet.charStep, sheet.cellLead]);

  /** 初次挂载、版式 / 纸张 / 字号变化、以及内容长度变化后重算页数。 */
  useEffect(() => {
    if (freeform) {
      reportScroll();
      return;
    }
    recalcPages();
  }, [
    recalcPages,
    reportScroll,
    freeform,
    letterLayout,
    paperId,
    letterSize,
    sheet.width,
    sheet.height,
    sheet.pitch,
    doc.text,
  ]);

  /** 工具栏按下态由当前选区直接派生，不依赖浏览器的 selectionchange。 */
  const pressed = useMemo(() => {
    const next: Record<string, boolean> = {};
    for (const tool of TOOLS) {
      if (tool.toggle !== true) continue;
      next[tool.id] = adapter.isActive(tool.id);
    }
    return next;
  }, [adapter, doc, selection.start, selection.end]);

  const tools = useMemo(
    () => TOOLS.filter((tool) => tool.isAvailable === undefined || tool.isAvailable(adapter.capabilities)),
    [adapter.capabilities],
  );

  const vertical = letterLayout === 'vertical';
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  /**
   * 把适配器交给页面级工具条（hideStrip 时才需要）。
   *
   * 只在「工具身份」变化时上报一次：适配器随 run/isActive 的引用变化而重建，
   * 但 setHTML / focus 不变，页面持有旧引用也能执行命令。
   * 这里只转发 run / isActive / focus，getHTML 等仍读最新适配器。
   */
  const runRef = useRef(adapter.run);
  const activeRef = useRef(adapter.isActive);
  runRef.current = adapter.run;
  activeRef.current = adapter.isActive;

  const exposedAdapter = useMemo<EditorAdapter>(
    () => ({
      ...adapter,
      run: (command) => runRef.current(command),
      isActive: (command) => activeRef.current(command),
    }),
    [adapter],
  );

  useEffect(() => {
    if (hideStrip !== true || onAdapterReady === undefined) return;
    onAdapterReady(exposedAdapter);
    return () => onAdapterReady(null);
  }, [exposedAdapter, hideStrip, onAdapterReady]);

  return (
    <section
      className={styles.shell}
      style={sheetStyle}
      aria-label="正文编辑器"
      data-compact={compact ? 'true' : 'false'}
      data-accent={accent ? 'true' : undefined}
      data-notes-body={freeform ? 'true' : undefined}
    >
      {/* 工具栏改为纸张左侧的纵向导轨：横排在纸张顶部会吃掉 44px 高度，
          而纸张高度由「槽位可用高度」决定，工具栏每高一像素，纸就矮一像素。
          竖排导轨不占高度，纸张能拿到完整的垂直空间。

          结构：stage（横向 flex）> 工具栏 + slot > stack（纸 + 翻页器）
          slot 必须 width:100% 且 flex:1：它的 clientWidth 是「纸张可用宽度」
          的上限；若让它收缩到内容宽度，上限会随纸张变大而变大，
          形成「纸大 → 上限大 → 纸更大」的自我放大循环。
          工具栏用绝对定位、stage 用 padding-left 预留同宽，
          这样 slot 的真实宽度已经是扣掉工具栏后的值。 */}
      {/*
        紧凑模式（稿格）：工具栏改为纸面上方的一行。
        纸张模式的纵向导轨靠绝对定位 + 50px 预留实现，稿格没有纸边可贴，
        留着会既吃宽度又与实测链打架；但工具本身不能少 —— 整条撤掉等于
        把加粗/列表/撤销从界面拿掉。因此同一份 TOOLS 在这里重画一次。
      */}
      <div className={styles.stage}>
        <div className={styles.slot} ref={slotRef}>
          <div className={styles.stack}>
            {/* 工具栏：绝对定位在纸张左侧。
                必须挂在 stack 上而不是 stage 上——stack 的宽度就是纸张宽度、
                位置随纸张居中而移动，工具条才能始终紧贴纸的左边；
                若挂在 stage 上，它会固定在最左，纸一居中就与它拉开一大段空隙。 */}
            <div className={styles.toolbar} role="toolbar" aria-label="正文编辑工具栏" hidden={hideStrip}>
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

            <div
              className={styles.paper}
              data-layout={letterLayout}
              data-frame={paper.frame}
              data-pattern={paper.pattern}
            >
              <div className={styles.editor}>
                <GridEditor
                  doc={doc}
                  selection={selection}
                  perLine={sheet.perLine}
                  geometry={{
                    pitch: sheet.pitch,
                    cell: sheet.charStep,
                    // 实测字宽：Range 取单字矩形时会把尾随 letter-spacing 算进宽度，
                    // 光标必须用 advance 而非 rect.width 反推墨迹中心。
                    advance: charAdvance,
                    // 首字偏移 = 半个字距（.row 的 padding），兜底几何与 DOM 路径共用
                    lead: sheet.cellLead,
                    // 书写轴取「有效跨度」textSpan = N×charStep + 2×cellLead，
                    // 它等于 .editor 扣掉 edgePad 后的内容区尺寸。交叉轴由 GridEditor
                    // 用 rows×pitch 自行算出。edgePad 由 .editor padding 承担，
                    // .grid 原点落在首字格左上角，正好填满内容区：既不溢出被裁，
                    // 也不会叠加出双倍 edgePad 空白。
                    inkWidth: sheet.textSpan,
                    inkHeight: sheet.textSpan,
                    vertical,
                  }}
                  vertical={vertical}
                  disabled={disabled}
                  placeholder="写下您想说的话…"
                  describedBy={bodyError !== undefined ? 'body-error' : undefined}
                  textareaRef={textareaRef}
                  scrollRef={scrollRef}
                  onScroll={handleScroll}
                  ownScroll={!freeform}
                  onCaret={focusAt}
                  onRange={setSelection}
                />
              </div>
            </div>

            {/* 翻页器常驻：按页数条件渲染会让它出现/消失，纸高随之跳变，
                纸张宽度也跟着缩水。只有一页时禁用两个按钮即可。
                稿格模式没有页，整个翻页器不渲染 —— 位置改由状态条按行显示。 */}
            {freeform ? null : (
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
          </div>
        </div>
      </div>

      {bodyError !== undefined ? (
        <p className={styles.error} id="body-error" role="alert">
          {bodyError}
        </p>
      ) : null}

      {/*
        字数与网格：只给屏幕阅读器与测试用，界面上的字数在侧栏。
        稿格模式的「行」是全部视觉行（写完的 + 未写的），不是一页的行数；
        纸张模式的 sheet.lines 是一页的行数。两种模式对应不同语义，
        因此按模式分别输出，避免读屏把「1 行」念成一页只有一行。
      */}
      <span className="visually-hidden" data-char-count>
        {freeform
          ? `${charCount} 字 · 共 ${visualLineCount} ${vertical ? '列' : '行'} · 每${vertical ? '列' : '行'} ${sheet.perLine} 字 · 顶部第 ${firstVisibleLine + 1} ${vertical ? '列' : '行'}`
          : `${charCount} 字 · ${sheet.lines} ${vertical ? '列' : '行'} × ${sheet.perLine} 字`}
      </span>
    </section>
  );
}
