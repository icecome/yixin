/**
 * LegacyLetterDetailPage：状态机详情页（拆阅 / 撤回 / 回信 / 事件轨迹 / 对话串）。
 *
 * 与公共 `/letter/:letterNo` 并存：本页服务 `/letters/:id` 慢信流程，需登录；
 * 公共编号详情页只做单封只读，不暴露状态机权限与事件。
 *
 * 行为要点：
 * - 收信人在未拆阅时不展示正文（服务端送达后才下发正文；此处按 canOpen/openedAt 控制）；
 * - 拆阅幂等：重复点击不会产生第二个回执；
 * - 回信默认带引用（服务端生成引用模板），引用块默认折叠；
 * - 对话串为空时给出明确引导；
 * - 撤回失败按 `details.reason` 给出人话解释。
 */
import { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';

import type { LetterDetail } from '@chisu/shared-types';

import { EmptyState } from '../../components/EmptyState/EmptyState';
import { QuoteBlock } from '../../components/QuoteBlock/QuoteBlock';
import { RecallButton } from '../../components/RecallButton/RecallButton';
import { StatusBadge } from '../../components/StatusBadge/StatusBadge';
import { ThreadStrip } from '../../components/ThreadStrip/ThreadStrip';
import { useCountdown } from '../../features/delivery/useCountdown';
import {
  useLetterDetail,
  useLetterEvents,
  useOpenLetter,
  useRecallLetter,
  useThread,
} from '../../features/letters/api';
import { formatEventType, formatFullDateTime } from '../../lib/format';
import { isNormalizedApiError, readErrorMessage } from '../../lib/http';
import styles from './LegacyLetterDetailPage.module.css';

/** 撤回失败原因 → 人话。 */
const RECALL_REASON_TEXT: Record<string, string> = {
  OPENED: '对方已经拆阅了这封信，撤回通道已关闭。',
  DELIVERED: '信已经送到对方信箱，无法再撤回。',
  STATE: '这封信当前的状态不支持撤回。',
  NOT_SEALED: '信件还没有封装，不需要撤回。',
};

/**
 * 信件详情页。
 */
export function LegacyLetterDetailPage() {
  const params = useParams<{ id: string }>();
  const letterId = params.id ?? null;
  const navigate = useNavigate();

  const detailQuery = useLetterDetail(letterId);
  const eventsQuery = useLetterEvents(letterId, letterId !== null);
  const threadQuery = useThread(letterId);

  const openMutation = useOpenLetter();
  const recallMutation = useRecallLetter();

  const [openError, setOpenError] = useState<string | null>(null);
  const [recallError, setRecallError] = useState<string | null>(null);
  const [recallNotice, setRecallNotice] = useState<string | null>(null);

  const letter: LetterDetail | null = detailQuery.data ?? null;

  const remaining = useCountdown(
    letter?.recallDeadlineAt ?? null,
    1000,
    letter !== null && (letter.status === 'SENT' || letter.status === 'IN_TRANSIT'),
  );

  const isRecipient = letter?.permissions.canOpen === true || letter?.permissions.canReply === true;
  const isOpened = letter !== null && letter.openedAt !== null;
  // 正文可见规则：自己写的信随时可见；作为收信人必须已拆阅（服务端在送达后即下发正文，
  // 但界面上仍以 openedAt 作为「被读过」的语义开关，避免未拆先读）。
  const showBody = letter !== null && (!isRecipient || isOpened);

  const queryClient = useQueryClient();

  const handleOpen = useCallback(async () => {
    if (letter === null) return;
    setOpenError(null);
    try {
      const result = await openMutation.mutateAsync({ letterId: letter.id });
      // 直接用解阅响应里的最新信件替换缓存，避免偶发重取延迟导致正文仍被遮住。
      queryClient.setQueriesData<LetterDetail>(
        { queryKey: ['letter', letter.id] },
        () => result.letter,
      );
      await detailQuery.refetch();
    } catch (error) {
      setOpenError(readErrorMessage(error));
    }
  }, [letter, openMutation, detailQuery, queryClient]);

  const handleRecall = useCallback(async () => {
    if (letter === null) return;
    setRecallError(null);
    setRecallNotice(null);
    try {
      const result = await recallMutation.mutateAsync({ letterId: letter.id });
      setRecallNotice(result.message);
      await detailQuery.refetch();
    } catch (error) {
      if (isNormalizedApiError(error) && error.error.code === 'INVALID_STATE_TRANSITION') {
        const reason = typeof error.error.details.reason === 'string' ? error.error.details.reason : 'STATE';
        setRecallError(RECALL_REASON_TEXT[reason] ?? error.error.message);
        return;
      }
      if (isNormalizedApiError(error) && error.error.code === 'RECALL_WINDOW_EXPIRED') {
        setRecallError('已超过撤回时限，信件仍在途中。');
        return;
      }
      setRecallError(readErrorMessage(error));
    }
  }, [letter, recallMutation, detailQuery]);

  const threadItems = threadQuery.data?.items ?? [];

  const events = useMemo(() => eventsQuery.data?.items ?? [], [eventsQuery.data]);

  if (letterId === null) {
    return <EmptyState title="没有指定信件" description="请从信箱里选一封。" />;
  }

  if (detailQuery.isLoading) {
    return <p className={styles.loading}>正在取信…</p>;
  }

  if (detailQuery.isError || letter === null) {
    const message = detailQuery.isError ? readErrorMessage(detailQuery.error) : '信件不存在';
    return (
      <EmptyState
        title="这封信暂时打不开"
        description={message}
        action={
          <button type="button" className={styles.ghost} onClick={() => navigate('/mailbox')}>
            回到信箱
          </button>
        }
      />
    );
  }

  const title = letter.subject !== null && letter.subject.length > 0 ? letter.subject : '（无题）';

  return (
    <article className={styles.page}>
      <header className={styles.head}>
        <div className={styles.headMain}>
          <h1 className={styles.title}>{title}</h1>
          <div className={styles.subline}>
            <StatusBadge status={letter.status} />
            <span className={styles.route}>
              {letter.sender.displayName} → {letter.recipient.displayName}
            </span>
            <span className={styles.time}>
              {letter.sentAt !== null ? `寄出于 ${formatFullDateTime(letter.sentAt)}` : `创建于 ${formatFullDateTime(letter.createdAt)}`}
            </span>
          </div>
        </div>
      </header>

      {letter.quote !== null ? (
        <QuoteBlock excerpt={letter.quote.excerpt} sourceLetterId={letter.quote.sourceLetterId} />
      ) : null}

      {letter.permissions.canOpen ? (
        <section className={styles.openGate} data-testid="open-gate">
          <p className={styles.openHint}>{letter.sender.displayName} 的信到了。拆开它，时间才开始流动。</p>
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              void handleOpen();
            }}
            disabled={openMutation.isPending}
            data-testid="open-button"
          >
            {openMutation.isPending ? '正在拆开…' : '拆阅'}
          </button>
          {openError !== null ? (
            <p className={styles.error} role="alert">
              {openError}
            </p>
          ) : null}
        </section>
      ) : null}

      {showBody ? (
        <div className={styles.paper} data-testid="letter-body">
          {letter.contentMd.split('\n').map((line, index) =>
            line.trim().length === 0 ? (
              <p key={`blank-${index}`} className={styles.blank} aria-hidden="true" />
            ) : (
              <p key={`line-${index}`} className={styles.line}>
                {line}
              </p>
            ),
          )}
        </div>
      ) : isRecipient ? (
        <p className={styles.sealedHint}>封信还合着，等它在合适的时候展开。</p>
      ) : null}

      {letter.permissions.canViewReceipt && letter.openedAt !== null ? (
        <p className={styles.receipt} data-testid="read-receipt">
          对方已于 {formatFullDateTime(letter.openedAt)} 拆阅
        </p>
      ) : null}

      {letter.status === 'SENT' || letter.status === 'IN_TRANSIT' ? (
        <section className={styles.recallSection}>
          <RecallButton
            permissions={letter.permissions}
            remainingSeconds={remaining}
            onRecall={() => {
              void handleRecall();
            }}
            pending={recallMutation.isPending}
            errorMessage={recallError}
            successMessage={recallNotice}
          />
          {letter.etaAt !== null ? (
            <p className={styles.eta}>预计 {formatFullDateTime(letter.etaAt)} 抵达</p>
          ) : null}
        </section>
      ) : null}

      <section className={styles.actions}>
        {letter.permissions.canEdit ? (
          <button
            type="button"
            className={styles.primary}
            onClick={() => navigate(`/letters/${letter.id}/edit`)}
          >
            继续编辑
          </button>
        ) : null}
        {letter.permissions.canSeal ? (
          <button type="button" className={styles.primary} onClick={() => navigate(`/seal/${letter.id}`)}>
            去封装
          </button>
        ) : null}
        {letter.permissions.canSend ? (
          <button type="button" className={styles.primary} onClick={() => navigate(`/seal/${letter.id}`)}>
            寄出这封信
          </button>
        ) : null}
        {letter.permissions.canReply ? (
          <button
            type="button"
            className={styles.primary}
            onClick={() => navigate(`/compose?replyTo=${letter.id}`)}
            data-testid="reply-button"
          >
            回信
          </button>
        ) : null}
        {letter.permissions.canRecall ? (
          <button
            type="button"
            className={styles.ghost}
            onClick={() => {
              void handleRecall();
            }}
            disabled={recallMutation.isPending}
          >
            撤回
          </button>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="thread-heading">
        <h2 id="thread-heading" className={styles.sectionTitle}>
          这一串信
        </h2>
        {threadItems.length === 0 ? (
          <EmptyState
            title="这一串信还只有一封"
            description="等对方拆阅后回信，这里会长出第二封，把你们的话接起来。"
          />
        ) : (
          <ThreadStrip items={threadItems} currentLetterId={letter.id} />
        )}
      </section>

      <section className={styles.section} aria-labelledby="events-heading">
        <h2 id="events-heading" className={styles.sectionTitle}>
          这封信走过的路
        </h2>
        {events.length === 0 ? (
          <p className={styles.emptyEvents}>还没有可供回顾的节点。</p>
        ) : (
          <ol className={styles.timeline}>
            {events.map((event) => (
              <li key={event.id} className={styles.timelineItem}>
                <span className={styles.timelineTime}>{formatFullDateTime(event.occurredAt)}</span>
                <span className={styles.timelineType}>{formatEventType(String(event.type))}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

    </article>
  );
}
