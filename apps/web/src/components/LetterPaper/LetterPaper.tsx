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
 * 分页容量由 textGrid 给出（可用行数 × 每行字数），标题占一行时首页少一行。
 * 超长块按字符切分并包回同名标签，所以每页正文严格不超过可用行数。
 */
import { useMemo, useState } from 'react';

import type { LetterAttachmentView } from '@chisu/shared-types';

import { formatFullDateTime } from '../../lib/format';
import {
  DEFAULT_PAPER_ID,
  fitSheet,
  getPaper,
  LETTER_FONT_SIZE_PX,
  type LetterLayout,
  type PaperSize,
  type Sheet,
} from '../../lib/paper-preset';
import { CONTENT_PADDING, FRAME_WIDTH } from '../../lib/paper-preset';
import { paginateLetter } from '../../lib/paginate';
import { useSheetSize } from '../../features/letter-font/use-sheet-size';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import type { LetterSize } from '../../features/letter-font/use-letter-size';
import styles from './LetterPaper.module.css';

export interface LetterPaperProps {
  title: string;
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
  /** 纸张颜色预设 id */
  paperId?: string;
  /**
   * 纸面尺寸（可选）。
   *
   * 不传时按自身槽位高度量测——预览没有工具栏，可用高度比写作视图大，
   * 纸张因此更接近「真实纸张」的观感，分页器也能抵到视口底部。
   */
  size?: PaperSize;
}

export function LetterPaper({
  title,
  contentHtml,
  contentText,
  signature,
  createdAt,
  toEmail,
  attachments = [],
  letterSize,
  letterLayout,
  paperId,
  size,
}: LetterPaperProps) {
  const [pageIndex, setPageIndex] = useState(0);

  const paper = getPaper(paperId ?? DEFAULT_PAPER_ID);
  const bodyPx = LETTER_FONT_SIZE_PX[letterSize];

  // 一个汉字的实际步进：横排 = 字号；竖排由字体竖排度量决定
  const charAdvance = useCharAdvance(bodyPx, letterLayout, 'var(--font-letter)');

  // 自己量槽位：预览没有工具栏，可用高度更大，纸也更大
  const measured = useSheetSize(bodyPx, letterLayout, charAdvance);

  // 与写作页同一套规格：纸高取整到整数行，行距由字号决定
  const sheet: Sheet = useMemo(() => {
    // 与写作页同源：只用高度推导，保证行数整除、分页与界栏对齐
    if (size === undefined) return measured.sheet;
    return fitSheet(size.height, bodyPx, letterLayout, charAdvance);
  }, [size, measured.sheet, bodyPx, letterLayout, charAdvance]);

  const hasTitle = title.trim().length > 0;

  const pages = useMemo(
    () => paginateLetter(contentHtml, contentText, sheet, hasTitle),
    [contentHtml, contentText, sheet, hasTitle],
  );

  // 内容变短后页码可能越界，钳制到最后一页
  const safeIndex = Math.min(pageIndex, pages.length - 1);
  const current = pages[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === pages.length - 1;

  const sheetStyle: React.CSSProperties = {
    '--sheet-width': `${sheet.width}px`,
    '--sheet-height': `${sheet.height}px`,
    '--rule-pitch': `${sheet.pitch}px`,
    // 行边界线：从内容区顶端起每 pitch 一条，共 lines + 1 条（+1px 让末线不被裁）
    '--rule-extent': `${sheet.lines * sheet.pitch + 1}px`,
    // 正文区取整行 / 整列：有标题时标题占 1 行（1 列）。
    // 界栏线已覆盖标题行，因此正文区高度 = 可用行数 × 行距。
    // 正文区填满框内，只扣掉标题占的那一行 / 一列
    '--body-height': `${letterLayout === 'vertical' ? sheet.inkHeight : sheet.inkHeight - (hasTitle ? sheet.pitch : 0)}px`,
    '--body-width': `${letterLayout === 'vertical' ? sheet.inkWidth - (hasTitle ? sheet.pitch : 0) : sheet.inkWidth}px`,
    // 框线内缩：纸边到框线的距离，界栏与文字都从框线内侧起算。
    // 四边各自独立：上下宽、左右窄，且下略宽于上（信笺版心惯例）
    '--frame-inset-top': `${sheet.frameInsetTop}px`,
    '--frame-inset-bottom': `${sheet.frameInsetBottom}px`,
    '--frame-inset-left': `${sheet.frameInsetLeft}px`,
    '--frame-inset-right': `${sheet.frameInsetRight}px`,
    // 外框比界栏粗：信笺的框线总是比内线醒目
    '--frame-width': `${FRAME_WIDTH}px`,
    // 框线内侧到版心的内衬：文字与界栏都不贴框线
    '--content-padding': `${CONTENT_PADDING}px`,
    // 每字步进：由框内宽度 / 每行字数算出，保证每字等宽
    '--char-step': `${sheet.charStep}px`,
    '--rule-color': paper.tint,
    '--sheet-bg': paper.bgColor,
    '--letter-body-size': `${bodyPx}px`,
  } as React.CSSProperties;

  return (
    <div className={styles.frame}>
      <div className={styles.slot} ref={measured.slotRef}>
      <article className={styles.paper} style={sheetStyle} data-layout={letterLayout} data-frame={paper.frame}>
        {isFirst && hasTitle ? <h2 className={styles.title}>{title}</h2> : null}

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
      {(
        <nav className={styles.pager} aria-label="信纸翻页">
          <button
            type="button"
            className={styles.pagerButton}
            disabled={isFirst || pages.length <= 1}
            onClick={() => setPageIndex(Math.max(0, safeIndex - 1))}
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
            onClick={() => setPageIndex(Math.min(pages.length - 1, safeIndex + 1))}
          >
            下一页
          </button>
        </nav>
      )}
    </div>
  );
}
