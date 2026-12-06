/**
 * SealPage：封装确认 + ETA 依据（F-05 主页面）。
 *
 * 页面职责：
 * - 展示"封装"按钮与 ETA 预览（调用 seal 接口后展示服务端返回的 formulaText）；
 * - 封装后展示寄出按钮与撤回倒计时；
 * - 撤回结果/失败原因直接用人话展示。
 */
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import type { EtaBreakdownDto, LetterDetail, SealResponse, SendResponse } from '@chisu/shared-types';

import { EtaBreakdown } from '../../components/EtaBreakdown/EtaBreakdown';
import { RecallButton } from '../../components/RecallButton/RecallButton';
import { StatusBadge } from '../../components/StatusBadge/StatusBadge';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { useCountdown } from '../../features/delivery/useCountdown';
import { useLetterDetail, useRecallLetter, useSealLetter, useSendLetter } from '../../features/letters/api';
import { formatDateTime } from '../../lib/format';
import { readErrorMessage } from '../../lib/http';
import styles from './SealPage.module.css';

/**
 * 信封确认页。
 */
export function SealPage() {
  const params = useParams<{ id: string }>();
  const letterId = params.id ?? null;
  const navigate = useNavigate();

  const detailQuery = useLetterDetail(letterId);
  const sealMutation = useSealLetter();
  const sendMutation = useSendLetter();
  const recallMutation = useRecallLetter();

  const [sealResult, setSealResult] = useState<SealResponse | null>(null);
  const [sendResult, setSendResult] = useState<SendResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recallMessage, setRecallMessage] = useState<string | null>(null);
  const [recallError, setRecallError] = useState<string | null>(null);

  const letter: LetterDetail | null = sendResult?.letter ?? sealResult?.letter ?? detailQuery.data ?? null;

  const breakdown: EtaBreakdownDto | null = useMemo(() => {
    if (sealResult !== null) return sealResult.eta.breakdown;
    return letter?.etaBreakdown ?? null;
  }, [sealResult, letter]);

  const explainLines = useMemo(() => sealResult?.eta.explainLines ?? [], [sealResult]);

  const deadline = letter?.recallDeadlineAt ?? null;
  const canCountDown = letter !== null && (letter.status === 'SENT' || letter.status === 'IN_TRANSIT');
  const remaining = useCountdown(deadline, 1000, canCountDown);

  const handleSeal = useCallback(async () => {
    if (letter === null) return;
    setErrorMessage(null);
    try {
      const result = await sealMutation.mutateAsync({
        letterId: letter.id,
        body: { expectedVersion: letter.version, envelopeType: letter.envelopeType ?? undefined },
      });
      setSealResult(result);
    } catch (error) {
      setErrorMessage(readErrorMessage(error));
    }
  }, [letter, sealMutation]);

  const handleSend = useCallback(async () => {
    if (letter === null) return;
    setErrorMessage(null);
    try {
      const result = await sendMutation.mutateAsync({
        letterId: letter.id,
        expectedVersion: letter.version,
      });
      setSendResult(result);
    } catch (error) {
      setErrorMessage(readErrorMessage(error));
    }
  }, [letter, sendMutation]);

  const handleRecall = useCallback(async () => {
    if (letter === null) return;
    setRecallError(null);
    setRecallMessage(null);
    try {
      const result = await recallMutation.mutateAsync({ letterId: letter.id });
      setRecallMessage(result.message);
      navigate(`/letters/${result.letter.id}`);
    } catch (error) {
      setRecallError(readErrorMessage(error));
    }
  }, [letter, recallMutation, navigate]);

  if (letterId === null) {
    return <EmptyState title="没有指定信件" description="请从信箱中打开一封信。" />;
  }

  if (detailQuery.isError) {
    return <EmptyState title="找不到这封信" description={readErrorMessage(detailQuery.error)} />;
  }

  if (letter === null) {
    return <p className={styles.loading}>正在取信…</p>;
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>{letter.subject !== null && letter.subject.length > 0 ? letter.subject : '（无题）'}</h1>
        <StatusBadge status={letter.status} />
      </header>

      <dl className={styles.meta}>
        <div className={styles.metaRow}>
          <dt>收信人</dt>
          <dd>
            {letter.recipient.displayName}
            {letter.recipient.city !== null && letter.recipient.city !== undefined ? ` · ${letter.recipient.city}` : ''}
          </dd>
        </div>
        <div className={styles.metaRow}>
          <dt>信封</dt>
          <dd>{letter.envelopeType ?? '未选择'}</dd>
        </div>
        {letter.sealedAt !== null ? (
          <div className={styles.metaRow}>
            <dt>封装于</dt>
            <dd>{formatDateTime(letter.sealedAt)}</dd>
          </div>
        ) : null}
        {letter.sentAt !== null ? (
          <div className={styles.metaRow}>
            <dt>寄出于</dt>
            <dd>{formatDateTime(letter.sentAt)}</dd>
          </div>
        ) : null}
        {sendResult !== null ? (
          <div className={styles.metaRow}>
            <dt>预计送达</dt>
            <dd>{sendResult.delivery.etaText}</dd>
          </div>
        ) : null}
      </dl>

      {breakdown !== null ? (
        <EtaBreakdown
          breakdown={breakdown}
          explainLines={explainLines}
          etaAt={letter.etaAt}
          etaText={sendResult?.delivery.etaText ?? null}
        />
      ) : (
        <p className={styles.hint}>封装后即可看到投递时间依据。</p>
      )}

      {errorMessage !== null ? (
        <p className={styles.error} role="alert">
          {errorMessage}
        </p>
      ) : null}

      <footer className={styles.actions}>
        {letter.status === 'DRAFT' ? (
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              void handleSeal();
            }}
            disabled={sealMutation.isPending || letter.contentMd.trim().length === 0}
            data-testid="confirm-seal"
          >
            {sealMutation.isPending ? '正在封装…' : '确认封装'}
          </button>
        ) : null}

        {letter.status === 'SEALED' ? (
          <>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                void handleSend();
              }}
              disabled={sendMutation.isPending}
              data-testid="send-button"
            >
              {sendMutation.isPending ? '正在寄出…' : '寄出'}
            </button>
            <button
              type="button"
              className={styles.ghost}
              onClick={() => navigate(`/letters/${letter.id}/edit`)}
            >
              退回编辑
            </button>
          </>
        ) : null}

        {letter.status === 'SENT' || letter.status === 'IN_TRANSIT' ? (
          <RecallButton
            permissions={letter.permissions}
            remainingSeconds={remaining}
            onRecall={() => {
              void handleRecall();
            }}
            pending={recallMutation.isPending}
            errorMessage={recallError}
            successMessage={recallMessage}
          />
        ) : null}

        <button type="button" className={styles.ghost} onClick={() => navigate(`/letters/${letter.id}`)}>
          查看信件
        </button>
      </footer>
    </div>
  );
}
