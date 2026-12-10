/**
 * LetterPaper：信纸（预设样式 + 分页 + 翻页）。
 *
 * 纸张规格来自 lib/paper-preset.ts：
 *   八行笺 / 十行笺 × 朱砂红 / 墨黑 × 单线 / 双线 / 空白
 *   行数是纸张固有属性，不随字号变——字号只影响每行装多少字。
 *
 * 版式：
 *   横排 → 横线界栏，标题在首行
 *   竖排 → 竖线界栏，标题在右起首列
 *
 * 分页只影响显示，不改变存储：contentHtml / contentText 始终是全文。
 */
import { useMemo, useState } from 'react';

import type { LetterAttachmentView } from '@chisu/shared-types';

import { formatFullDateTime } from '../../lib/format';
import {
  LETTER_FONT_SIZE_PX,
  PAPER_SIZE,
  getPaper,
  linePitch,
  type PaperPreset,
} from '../../lib/paper-preset';
import { charsPerPage, pageGrid, paginateLetter, titleLines } from '../../lib/paginate';
import type { LetterSize } from '../../features/letter-font/use-letter-size';
import type { LetterLayout } from '../../features/letter-font/use-letter-layout';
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
  /** 当前字号，决定每行字数 */
  letterSize: LetterSize;
  /** 当前版式，决定书写方向 */
  letterLayout: LetterLayout;
  /** 纸张预设 id；不传用默认（仿古红八行） */
  paperId?: string;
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
}: LetterPaperProps) {
  const [pageIndex, setPageIndex] = useState(0);

  const vertical = letterLayout === 'vertical';
  const paper: PaperPreset = getPaper(paperId ?? 'red-8');
  const bodyPx = LETTER_FONT_SIZE_PX[letterSize];
  // 标题字号约为正文的 1.55 倍（26/17、30/19、34/22），与 tokens.css 一致
  const titlePx = Math.round(bodyPx * 1.55);

  const capacity = charsPerPage(paper, bodyPx, letterLayout);
  const grid = pageGrid(paper, bodyPx, letterLayout);
  const hasTitle = title.trim().length > 0;
  // 首页标题占用的行数换算成字符数，从首页容量里扣除
  const firstDeduction = hasTitle ? titleLines(titlePx, bodyPx) * grid.perLine : 0;

  const pages = useMemo(
    () => paginateLetter(contentHtml, contentText, capacity, firstDeduction),
    [contentHtml, contentText, capacity, firstDeduction],
  );

  // 内容变短后页码可能越界，钳制到最后一页
  const safeIndex = Math.min(pageIndex, pages.length - 1);
  const current = pages[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === pages.length - 1;

  // 界栏间距与纸张尺寸由预设决定，用内联变量下发
  const size = PAPER_SIZE[letterLayout];
  const pitch = linePitch(paper, letterLayout);
  const paperStyle: React.CSSProperties = {
    '--sheet-width': `${size.width}px`,
    '--sheet-height': `${size.height}px`,
    '--sheet-pad-x': `${size.padX}px`,
    '--sheet-pad-y': `${size.padY}px`,
    '--rule-pitch': `${pitch}px`,
    '--rule-color': paper.lineColor,
    '--sheet-bg': paper.bgColor,
  } as React.CSSProperties;

  const paperClass = [
    vertical ? styles.paperVertical : styles.paper,
    paper.frame === 'double' ? styles.frameDouble : '',
    paper.hideLines === true ? styles.noLines : '',
  ]
    .filter((name) => name.length > 0)
    .join(' ');

  return (
    <div className={styles.frame}>
      <article className={paperClass} style={paperStyle} data-layout={letterLayout}>
        {/* 竖排：标题在右起首列；横排：标题在首行。
            标题只出现在第一页，且首页容量已扣除它占用的行数。 */}
        {isFirst && hasTitle ? <h2 className={styles.title}>{title}</h2> : null}

        {current.html.length > 0 ? (
          // 分页片段来自服务端清洗后的 HTML，或写信页本地 contenteditable 输出
          <div className={styles.body} dangerouslySetInnerHTML={{ __html: current.html }} />
        ) : (
          <div className={styles.body}>{current.text}</div>
        )}

        {/* 落款、日期、附件只在最后一页出现，与真实信一致。
            绝对定位到内容区底部，不挤占正文行数——否则分页算出的行数会与落款重叠。 */}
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

      {pages.length > 1 ? (
        <nav className={styles.pager} aria-label="信纸翻页">
          <button
            type="button"
            className={styles.pagerButton}
            disabled={isFirst}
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
            disabled={isLast}
            onClick={() => setPageIndex(Math.min(pages.length - 1, safeIndex + 1))}
          >
            下一页
          </button>
        </nav>
      ) : null}
    </div>
  );
}
