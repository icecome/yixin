/**
 * LetterEditor：长信正文编辑器（纯受控组件，无自动保存逻辑）。
 *
 * 自动保存由页面通过 `useAutosave` 编排，编辑器只负责：
 * - 受控渲染标题/正文；
 * - 上报字数与变化；
 * - 保持"纸"的排版观感（衬线、行高、留白）。
 */
import { useCallback } from 'react';

import { countChars } from '../../lib/format';
import styles from './LetterEditor.module.css';

export interface LetterEditorProps {
  subject: string;
  contentMd: string;
  onSubjectChange: (subject: string) => void;
  onContentChange: (content: string) => void;
  /** 只读（已封装或已寄出时为 true）。 */
  readOnly?: boolean;
  /** 正文最小行数。 */
  rows?: number;
}

/**
 * 受控信件编辑器。
 * @param props 见 {@link LetterEditorProps}。
 */
export function LetterEditor({
  subject,
  contentMd,
  onSubjectChange,
  onContentChange,
  readOnly = false,
  rows = 18,
}: LetterEditorProps) {
  const handleContent = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      onContentChange(event.target.value);
    },
    [onContentChange],
  );

  return (
    <div className={styles.sheet}>
      <input
        className={styles.subject}
        type="text"
        value={subject}
        placeholder="给这封信起个题目（可留白）"
        aria-label="信件标题"
        readOnly={readOnly}
        maxLength={120}
        onChange={(event) => onSubjectChange(event.target.value)}
      />
      <textarea
        className={styles.body}
        value={contentMd}
        placeholder={'写下想说的话。\n\n不必着急，停下来的地方，我们会替你留着。'}
        aria-label="信件正文"
        readOnly={readOnly}
        rows={rows}
        onChange={handleContent}
      />
      <div className={styles.meta}>
        <span className={styles.count}>{countChars(contentMd)} 字</span>
        {readOnly ? <span className={styles.readonly}>已定稿</span> : null}
      </div>
    </div>
  );
}
