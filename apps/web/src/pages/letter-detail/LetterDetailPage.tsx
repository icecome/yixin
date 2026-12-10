/**
 * 单封详情页（公共路由 `/letter/:letterNo`）。
 *
 * 权限差异只有一处：
 * - 匿名 / 注册非参与者：单封只读，不显示往来列表、不显示状态机操作；
 * - 注册参与者：额外显示「与对方的往来」与回信入口。
 *
 * 页面固定展示 scopeNotice，明确「只看这一封」的边界。
 */
import { useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { normalizeLetterNo } from '@chisu/shared-types';

import { formatFullDateTime } from '../../lib/format';
import { readErrorMessage } from '../../lib/http';
import { LetterPaper } from '../../components/LetterPaper/LetterPaper';
import { SkeletonDetail } from '../../components/Skeleton/Skeleton';
import { DEFAULT_PAPER_ID } from '../../lib/paper-preset';
import { useLetterLayout } from '../../features/letter-font/use-letter-layout';
import { useLetterSize } from '../../features/letter-font/use-letter-size';
import { useMeLetter, useMeThread, usePublicLetter } from '../../features/letters/public-api';
import { useIsAuthenticated } from '../../features/session/use-session';
import styles from './LetterDetailPage.module.css';

/**
 * 单封详情页。
 */
export function LetterDetailPage() {
  const params = useParams<{ letterNo: string }>();
  const navigate = useNavigate();
  const authenticated = useIsAuthenticated();
  const letterNo = params.letterNo !== undefined ? normalizeLetterNo(params.letterNo) : null;

  // 公共视图兜底（未登录也能看单封）；登录态同时拉取参与者信息。
  const publicQuery = usePublicLetter(letterNo);
  const mineQuery = useMeLetter(letterNo, authenticated);
  const threadQuery = useMeThread(letterNo, authenticated && mineQuery.data?.canViewThread === true);

  const copyNumber = useCallback(async () => {
    if (letterNo === null) return;
    try {
      await navigator.clipboard.writeText(letterNo);
    } catch {
      // 剪贴板不可用时静默失败：编号本身已在页面上可见可选中
    }
  }, [letterNo]);

  if (letterNo === null || letterNo.length === 0) {
    return (
      <div className={styles.statePage}>
        <h1 className={styles.stateTitle}>没有指定编号</h1>
        <p className={styles.stateLead}>请从首页凭编号查信，或打开收到的信件链接。</p>
        <Link to="/find" className={styles.outline}>
          凭编号查信
        </Link>
      </div>
    );
  }

  const { letterSize } = useLetterSize();
  const { letterLayout } = useLetterLayout();

  const loading = publicQuery.isLoading || (authenticated && mineQuery.isLoading);

  if (loading) {
    return <SkeletonDetail />;
  }

  const publicData = publicQuery.data ?? null;
  const mineData = mineQuery.data ?? null;
  const view = publicData !== null
    ? {
        letterNo: publicData.letterNo,
        title: publicData.title,
        fromEmail: publicData.fromEmail,
        toEmail: publicData.toEmail,
        createdAt: publicData.createdAt,
        contentText: publicData.contentText,
        contentHtml: publicData.contentHtml,
        signature: publicData.signature,
        attachments: publicData.attachments,
        scopeNotice: publicData.scopeNotice,
      }
    : mineData !== null
      ? {
          letterNo: mineData.letterNo,
          title: mineData.title,
          fromEmail: mineData.fromEmail,
          toEmail: mineData.toEmail,
          createdAt: mineData.createdAt,
          contentText: mineData.contentText,
          contentHtml: mineData.contentHtml,
          signature: mineData.signature,
          attachments: mineData.attachments,
          scopeNotice: '仅展示编号对应的一封信，不提供该收件人的其他信件。',
        }
      : null;

  if (view === null) {
    const message = publicQuery.isError
      ? readErrorMessage(publicQuery.error)
      : mineQuery.isError
        ? readErrorMessage(mineQuery.error)
        : '信件不存在';
    return (
      <div className={styles.statePage}>
        <h1 className={styles.stateTitle}>这封信暂时打不开</h1>
        <p className={styles.stateLead}>{message}</p>
        <div className={styles.stateActions}>
          <Link to="/find" className={styles.outline}>
            重新输入编号
          </Link>
          <button type="button" className={styles.ghost} onClick={() => navigate('/')}>
            回到首页
          </button>
        </div>
      </div>
    );
  }

  const isParticipant = mineData?.isParticipant === true;
  const threadItems = threadQuery.data?.items ?? [];

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div className={styles.headMain}>
          <h1 className={styles.title}>{view.title}</h1>
          <div className={styles.subline}>
            <span className={styles.mono}>{view.letterNo}</span>
            <span className={styles.route}>
              {view.fromEmail} → {view.toEmail}
            </span>
            <span className={styles.time}>{formatFullDateTime(view.createdAt)}</span>
          </div>
        </div>
        <button type="button" className={styles.outline} onClick={() => void copyNumber()}>
          复制编号
        </button>
      </header>

      <div className={styles.layout}>
        <LetterPaper
          title={view.title}
          contentHtml={view.contentHtml ?? ''}
          contentText={view.contentText}
          signature={view.signature}
          createdAt={view.createdAt}
          toEmail={view.toEmail}
          attachments={view.attachments}
          letterSize={letterSize}
          letterLayout={letterLayout}
          paperId={DEFAULT_PAPER_ID}
        />

        <aside className={styles.side}>
          <div className={styles.metaCard}>
            <dl className={styles.metaList}>
              <dt>信件编号</dt>
              <dd className={styles.mono}>{view.letterNo}</dd>
              <dt>发件邮箱</dt>
              <dd>{view.fromEmail}</dd>
              <dt>收件邮箱</dt>
              <dd>{view.toEmail}</dd>
              <dt>寄出时间</dt>
              <dd>{formatFullDateTime(view.createdAt)}</dd>
            </dl>
            <p className={styles.scopeNote}>{view.scopeNotice}</p>
          </div>

          {isParticipant ? (
            <div className={styles.threadCard}>
              <h2 className={styles.threadTitle}>
                与 {threadQuery.data?.otherEmail ?? '对方'} 的往来
                {threadItems.length > 0 ? `（${threadItems.length} 封）` : ''}
              </h2>
              {threadItems.length === 0 ? (
                <p className={styles.hint}>这一串信还只有一封。</p>
              ) : (
                <ul className={styles.threadList}>
                  {threadItems.map((item) => (
                    <li key={item.letterNo} className={styles.threadItem}>
                      <Link to={`/letter/${encodeURIComponent(item.letterNo)}`} className={styles.threadLink}>
                        <span className={styles.mono}>{item.letterNo}</span>
                        <span className={styles.threadTitleText}>{item.title}</span>
                        <span className={styles.threadTime}>{formatFullDateTime(item.createdAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link to={`/compose?replyTo=${encodeURIComponent(view.letterNo)}`} className={styles.primary}>
                回一封信
              </Link>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
