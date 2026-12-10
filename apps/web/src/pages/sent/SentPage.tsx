/**
 * 寄出成功页：展示编号，提供复制与查看入口。
 *
 * 状态来自 `navigate(..., { state })`；直接刷新该路由时没有 state，
 * 退化为「从地址栏编号展示」的只读提示，不伪造成功态。
 */
import { useCallback, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import styles from './SentPage.module.css';

interface SentState {
  letterNo?: string;
  letterId?: string;
  message?: string;
  anonymous?: boolean;
}

/**
 * 寄出成功页。
 */
export function SentPage() {
  const params = useParams<{ letterNo?: string }>();
  const location = useLocation();
  const state = (location.state ?? {}) as SentState;
  const letterNo = state.letterNo ?? params.letterNo ?? '';
  const [copied, setCopied] = useState(false);

  const copy = useCallback(async () => {
    if (letterNo.length === 0) return;
    try {
      await navigator.clipboard.writeText(letterNo);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [letterNo]);

  if (letterNo.length === 0) {
    return (
      <div className={styles.page}>
        <div className={styles.panel}>
          <h1 className={styles.title}>没有可展示的编号</h1>
          <p className={styles.lead}>请从写信页寄出一封信，或直接凭编号查信。</p>
          <div className={styles.actions}>
            <Link to="/compose" className={styles.primary}>
              写一封信
            </Link>
            <Link to="/find" className={styles.outline}>
              凭编号查信
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const anonymous = state.anonymous === true;

  return (
    <div className={styles.page}>
      <div className={styles.panel}>
        <div className={styles.icon} aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m5 12 4 4L19 6" />
          </svg>
        </div>
        <h1 className={styles.title}>信已寄出</h1>
        <p className={styles.lead}>
          {state.message ?? (anonymous ? '请记住这封信的编号，匿名状态只能凭编号查看这一封。' : '这封信已进入当前邮箱的往来记录。')}
        </p>

        <div className={styles.stamp} data-testid="sent-letter-no">
          <span className={styles.stampLabel}>LETTER NO.</span>
          <span className={styles.stampValue}>{letterNo}</span>
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => void copy()}>
            {copied ? '已复制' : '复制编号'}
          </button>
          <Link to={`/letter/${encodeURIComponent(letterNo)}`} className={styles.outline}>
            查看这封信
          </Link>
          <Link to="/" className={styles.ghost}>
            返回首页
          </Link>
        </div>
      </div>
    </div>
  );
}
