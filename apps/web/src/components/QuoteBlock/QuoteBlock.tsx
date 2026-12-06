/**
 * QuoteBlock：回信中的引用块（F-07 要求"默认折叠"）。
 *
 * 用原生 `<details>` 实现折叠，天然支持键盘与无障碍，
 * 默认 `open=false`，展开后显示引用原文摘要。
 */
import styles from './QuoteBlock.module.css';

export interface QuoteBlockProps {
  /** 引用摘要（服务端 `quote.excerpt`）。 */
  excerpt: string;
  /** 被引用信件 id（可选，用于展示"查看原信"）。 */
  sourceLetterId?: string | null;
  /** 被引用信件的标题（可选）。 */
  subject?: string | null;
}

/**
 * 渲染默认折叠的引用块。
 * @param props 见 {@link QuoteBlockProps}。
 */
export function QuoteBlock({ excerpt, sourceLetterId, subject }: QuoteBlockProps) {
  // 引用行去掉 markdown 引用前缀（`> `），只保留原话。
  const lines = excerpt
    .split('\n')
    .map((line) => line.replace(/^>\s?/, '').trim())
    .filter((line) => line.length > 0);

  return (
    <details className={styles.details} data-testid="quote-block">
      <summary className={styles.summary}>
        <span className={styles.summaryText}>
          引用
          {subject !== null && subject !== undefined && subject.length > 0 ? `《${subject}》` : '原信'}
          {lines.length > 0 ? `（${lines.length} 行）` : ''}
        </span>
        <span className={styles.chevron} aria-hidden="true" />
      </summary>
      <blockquote className={styles.quote}>
        {lines.length === 0 ? (
          <p className={styles.line}>（原信摘要为空）</p>
        ) : (
          lines.map((line, index) => (
            // 引用行按顺序渲染，重复行用索引做 key 可接受（列表不可重排）。
            <p key={`${index}-${line}`} className={styles.line}>
              {line}
            </p>
          ))
        )}
      </blockquote>
      {sourceLetterId !== null && sourceLetterId !== undefined && sourceLetterId.length > 0 ? (
        <a className={styles.link} href={`/letters/${sourceLetterId}`}>
          查看原信
        </a>
      ) : null}
    </details>
  );
}
