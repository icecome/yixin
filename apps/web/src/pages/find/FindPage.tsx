/**
 * 编号查信页（公共）。
 *
 * 输入完整编号 → 命中则进入单封详情；未命中给出明确错误。
 * 该页不提供任何「按邮箱搜索」入口，避免把单封只读扩展成信箱浏览。
 */
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { normalizeLetterNo } from '@chisu/shared-types';

import { readErrorMessage } from '../../lib/http';
import { usePublicLetter } from '../../features/letters/public-api';
import styles from './FindPage.module.css';

/**
 * 编号查信页。
 */
export function FindPage() {
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // 命中后才发起查询；未命中不请求，避免无意义网络往返。
  const letterQuery = usePublicLetter(target);

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setLocalError(null);
      const normalized = normalizeLetterNo(input);
      if (normalized.length === 0) {
        setLocalError('请输入信件编号');
        return;
      }
      setTarget(normalized);
    },
    [input],
  );

  // 查询成功 → 直接进入详情（replace 保留返回路径由详情页处理）
  if (letterQuery.isSuccess && target !== null) {
    navigate(`/letter/${encodeURIComponent(target)}`, { replace: true });
  }

  const queryError = letterQuery.isError ? readErrorMessage(letterQuery.error) : null;

  return (
    <div className={styles.page}>
      <section className={styles.panel} aria-labelledby="find-title">
        <h1 id="find-title" className={styles.title}>
          凭编号查信
        </h1>
        <p className={styles.lead}>输入完整信件编号，只查看编号对应的那一封信。</p>

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <label className="visually-hidden" htmlFor="letter-no">
            信件编号
          </label>
          <input
            id="letter-no"
            className={styles.input}
            value={input}
            placeholder="例如 YX-20261210-A7K9"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={localError !== null || queryError !== null}
            aria-describedby="find-hint"
            onChange={(event) => setInput(event.target.value)}
          />
          <button type="submit" className={styles.primary} disabled={letterQuery.isFetching}>
            {letterQuery.isFetching ? '正在查找…' : '查找信件'}
          </button>
        </form>

        <p className={styles.hint} id="find-hint">
          编号格式：YX-YYYYMMDD-XXXX。大小写不敏感，自动去除空格。
        </p>

        {localError !== null ? (
          <p className={styles.error} role="alert">
            {localError}
          </p>
        ) : null}
        {queryError !== null ? (
          <p className={styles.error} role="alert">
            {queryError}
          </p>
        ) : null}
      </section>
    </div>
  );
}
