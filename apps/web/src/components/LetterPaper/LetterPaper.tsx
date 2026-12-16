/**
 * LetterPaper：预览视图（完整成品样式 + 分页 + 翻页）。
 *
 * ═══ 与写作页的分工 ═══
 * 写作页只给落笔观感；这里是「寄出去的样子」：
 * 落款、日期、附件、寄往地址、页码，一页一张纸。
 *
 * ═══ 纸面与界栏怎么对齐 ═══
 * 与写作页同一套 Sheet：纸高 = 上下留白 + 行数 × 行距，
 * 界栏线按行距重复绘制，正文 line-height 等于行距，
 * 因此第 N 行文字永远落在第 N 条界栏里。
 *
 * ═══ 为什么正文不会超出界栏 ═══
 * 分页容量由 textGrid 给出（可用行数 × 每行字数），版心已不含标题带。
 * 超长块按字符切分并包回同名标签，所以每页正文严格不超过可用行数。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { LetterAttachmentView } from '@chisu/shared-types';

import { formatFullDateTime } from '../../lib/format';
import {
  DEFAULT_GAP_RATIO,
  DEFAULT_PAPER_ID,
  fitSheet,
  FRAME_GAP,
  FRAME_INNER,
  FRAME_WIDTH,
  getPaper,
  RULE_WIDTH,
  ruleExtentOf,
  type LetterLayout,
  type PaperSize,
  type Sheet,
} from '../../lib/paper-preset';
import { paginateLetter } from '../../lib/paginate';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import {
  DEFAULT_COLUMN_COUNT,
  type ColumnCount,
} from '../../features/letter-font/use-column-count';
import type { LetterSize } from '../../features/letter-font/use-letter-size';
import styles from './LetterPaper.module.css';

export interface LetterPaperProps {
  contentHtml: string;
  contentText: string;
  /** 落款；空则不渲染该行 */
  signature: string | null;
  /** 寄出时间；写信预览传当前时间 */
  createdAt: string;
  /** 收件人展示值，信纸页脚用 */
  toEmail: string;
  /** 图片附件；写信预览传已上传的附件 */
  attachments?: LetterAttachmentView[];
  /** 当前字号，决定行距与每行字数 */
  letterSize: LetterSize;
  /** 当前版式，决定书写方向 */
  letterLayout: LetterLayout;
  /** 竖排列数：8 列疏朗 / 10 列细密；横排忽略 */
  columnCount?: ColumnCount;
  /** 字距（相对字号的比例）：必须与写作视图一致，否则预览与编辑的字距不同 */
  letterGap?: number;
  /** 纸张颜色预设 id */
  paperId?: string;
  /**
   * 纸面尺寸（可选）。
   *
   * 不传时按自身槽位高度量测——预览没有工具栏，可用高度比写作视图大，
   * 纸张因此更接近「真实纸张」的观感，分页器也能抵到视口底部。
   */
  size?: PaperSize;
  /**
   * 隐藏内置翻页器：由外层（写信页标题栏）提供翻页按钮。
   * 不传保持旧行为（详情页等仍用内置翻页器）。
   */
  hidePager?: boolean;
  /**
   * 翻页器状态回调（仅在 hidePager 时有用）：外层标题栏据此渲染上一页 / 下一页。
   * 数字为 0 基页码与总页数。
   */
  onPagerChange?: (state: { pageIndex: number; pageCount: number; isFirst: boolean; isLast: boolean }) => void;
  /**
   * 翻页控制回调：外层拿到 goToPage 后由标题栏按钮调用。
   */
  onPagerApi?: (api: { goToPage: (target: number) => void } | null) => void;
}

export function LetterPaper({
  contentHtml,
  contentText,
  signature,
  createdAt,
  toEmail,
  attachments = [],
  letterSize,
  letterLayout,
  columnCount = DEFAULT_COLUMN_COUNT,
  letterGap = DEFAULT_GAP_RATIO,
  paperId,
  size,
  hidePager = false,
  onPagerChange,
  onPagerApi,
}: LetterPaperProps) {
  const [pageIndex, setPageIndex] = useState(0);

  const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
  const bodyPx = letterSize;

  // 一个汉字的实际步进：横排 = 字号；竖排由字体竖排度量决定
  const charAdvance = useCharAdvance(bodyPx, letterLayout, 'var(--font-letter)');

  // 自己量槽位：预览没有工具栏，可用高度更大，纸也更大。
  // 基准与写作页一致——都是最近的滚动容器（.appViewBody），不是视口：
  // 两者用同一把尺子，写作与预览才是同一张纸。
  const measured = useSheetSize(bodyPx, letterLayout, charAdvance);

  // 与写作页同一套规格：纸高取整到整数行，行距由字号决定
  const sheet: Sheet = useMemo(() => {
    // 与写作页同源：只用高度推导，保证行数整除、分页与界栏对齐。
    // 列数只影响竖排；从同一高度重建，写作与预览始终是同一张纸。
    return fitSheet(
      size?.height ?? measured.sheet.height,
      bodyPx,
      letterLayout,
      charAdvance,
      columnCount,
      paper.frame,
      letterGap,
    );
  }, [size, measured.sheet.height, bodyPx, letterLayout, charAdvance, columnCount, paper.frame, letterGap]);

  // 标题不在纸面渲染，版心与界栏从纸面四边留白内缘起算。
  const pages = useMemo(
    () => paginateLetter(contentHtml, contentText, sheet),
    [contentHtml, contentText, sheet],
  );

  // 内容变短后页码可能越界，钳制到最后一页
  const safeIndex = Math.min(pageIndex, pages.length - 1);
  const current = pages[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === pages.length - 1;

  // 外层标题栏翻页：把当前页码与总页数报给写信页（内置翻页器隐藏时才有意义）。
  useEffect(() => {
    if (onPagerChange === undefined) return;
    onPagerChange({ pageIndex: safeIndex, pageCount: pages.length, isFirst, isLast });
  }, [onPagerChange, safeIndex, pages.length, isFirst, isLast]);

  const goToPage = useCallback(
    (target: number) => setPageIndex(Math.max(0, Math.min(pages.length - 1, target))),
    [pages.length],
  );
  useEffect(() => {
    if (onPagerApi === undefined) return;
    onPagerApi({ goToPage });
    return () => onPagerApi(null);
  }, [onPagerApi, goToPage]);

  const sheetStyle: React.CSSProperties = {
    '--sheet-width': `${sheet.width}px`,
    '--sheet-height': `${sheet.height}px`,
    '--rule-pitch': `${sheet.pitch}px`,
    // 界栏只画内部 N−1 条，末边界交给框线，避免末线与外框 / 内框紧贴多一条线
    '--rule-extent': `${ruleExtentOf(sheet)}px`,
    // 正文区取整行 / 整列：inkHeight / inkWidth 已是纯版心，不再扣标题带。
    '--body-height': `${sheet.inkHeight}px`,
    '--body-width': `${sheet.inkWidth}px`,
    // 与写作视图同名的一整套契约变量（editor 别名供渲染层统一消费）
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

  return (
    <div className={styles.frame}>
      <div className={styles.slot} ref={measured.slotRef}>
      <article
      className={styles.paper}
      style={sheetStyle}
      data-layout={letterLayout}
      data-frame={paper.frame}
      data-pattern={paper.pattern ?? 'ruled'}
    >
        {current.html.length > 0 ? (
          // 分页片段来自服务端清洗后的 HTML，或写信页网格内核输出的白名单 HTML
          <div className={styles.body} dangerouslySetInnerHTML={{ __html: current.html }} />
        ) : (
          <div className={styles.body}>{current.text}</div>
        )}

        {/* 落款、日期、附件只在最后一页出现，与真实信一致。
            绝对定位到内容区底部，不挤占正文行——否则分页算出的行数会与落款重叠。 */}
        {isLast ? (
          <div className={styles.lastPage}>
            {attachments.length > 0 ? (
              <ul className={styles.attachments}>
                {attachments.map((item) => (
                  <li key={item.id}>
                    <img className={styles.attachmentImage} src={item.url} alt={item.name} />
                  </li>
                ))}
              </ul>
            ) : null}

            <div className={styles.closing}>
              {signature !== null && signature.trim().length > 0 ? (
                <p className={styles.signature}>{signature}</p>
              ) : null}
              <p className={styles.date}>{formatFullDateTime(createdAt)}</p>
            </div>

            <footer className={styles.footer}>寄往 {toEmail}</footer>
          </div>
        ) : null}
      </article>
      </div>

      {/* 翻页器常驻：条件渲染会让纸张高度跳变，翻页时视觉抖动 */}
      {hidePager ? null : (
        <nav className={styles.pager} aria-label="信纸翻页">
          <button
            type="button"
            className={styles.pagerButton}
            disabled={isFirst || pages.length <= 1}
            onClick={() => goToPage(safeIndex - 1)}
          >
            上一页
          </button>
          <span className={styles.pagerInfo} aria-live="polite">
            第 {safeIndex + 1} 页 / 共 {pages.length} 页
          </span>
          <button
            type="button"
            className={styles.pagerButton}
            disabled={pages.length <= 1 || isLast}
            onClick={() => goToPage(safeIndex + 1)}
          >
            下一页
          </button>
        </nav>
      )}
    </div>
  );
}
