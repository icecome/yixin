/**
 * LegacyComposePage：状态机草稿流程（自动保存 + 封装）。
 *
 * 与公共 `/compose` 并存：本页服务 `/letters/:id/edit` 草稿续写与封装；
 * 公共写信页是一次性寄出 + 编号回执，不走草稿状态机。
 *
 * 路由：
 * - `/compose` 新建草稿；
 * - `/compose?replyTo=<letterId>` 从某封信回信（带引用）；
 * - `/letters/:id/edit` 继续编辑既有草稿（刷新后从服务端 100% 还原）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import type { EnvelopeType, LetterDetail } from '@chisu/shared-types';

import { EnvelopePicker } from '../../components/EnvelopePicker/EnvelopePicker';
import { LetterEditor } from '../../components/LetterEditor/LetterEditor';
import { QuoteBlock } from '../../components/QuoteBlock/QuoteBlock';
import { SaveIndicator } from '../../components/SaveIndicator/SaveIndicator';
import { useCreateLetter, useLetterDetail, useSealLetter, useUpdateDraft } from '../../features/letters/api';
import { useDevUsers } from '../../features/session/use-session';
import { useAutosave, type DraftPayload } from '../../features/letters/useAutosave';
import { readErrorMessage } from '../../lib/http';
import { useSessionStore } from '../../features/session/session-store';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import styles from './LegacyComposePage.module.css';

/** 默认信封。 */
const DEFAULT_ENVELOPE: EnvelopeType = 'LINEN';

/**
 * 写信页。
 */
export function LegacyComposePage() {
  const params = useParams<{ id?: string }>();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const replyTo = search.get('replyTo');
  const routeLetterId = params.id ?? null;

  const currentUserId = useSessionStore((state) => state.userId);
  const usersQuery = useDevUsers();
  const detailQuery = useLetterDetail(routeLetterId);

  const createMutation = useCreateLetter();
  const updateMutation = useUpdateDraft();
  const sealMutation = useSealLetter();

  const [letter, setLetter] = useState<LetterDetail | null>(null);
  const [subject, setSubject] = useState<string>('');
  const [contentMd, setContentMd] = useState<string>('');
  const [envelope, setEnvelope] = useState<EnvelopeType>(DEFAULT_ENVELOPE);
  const [recipientId, setRecipientId] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [sealError, setSealError] = useState<string | null>(null);
  const [conflictLetter, setConflictLetter] = useState<LetterDetail | null>(null);
  const bootstrappedRef = useRef<boolean>(false);

  const version = letter?.version ?? 0;

  /** 保存成功：同步本地状态。 */
  const handleSaved = useCallback((saved: LetterDetail) => {
    setLetter(saved);
  }, []);

  const handleConflict = useCallback((latest: LetterDetail | null) => {
    setConflictLetter(latest);
  }, []);

  const autosave = useAutosave({
    letterId: letter?.id ?? null,
    version,
    onSaved: handleSaved,
    onConflict: handleConflict,
  });

  // 1) 既有草稿：从服务端加载并回填（"刷新后 100% 还原"）。
  useEffect(() => {
    if (routeLetterId === null) return;
    const loaded = detailQuery.data;
    if (loaded === undefined || loaded === null) return;
    if (letter !== null && letter.id === loaded.id && letter.version >= loaded.version) return;
    setLetter(loaded);
    setSubject(loaded.subject ?? '');
    setContentMd(loaded.contentMd);
    setEnvelope(loaded.envelopeType ?? DEFAULT_ENVELOPE);
    setRecipientId(loaded.recipient.id);
    autosave.setVersion(loaded.version);
    // autosave 的 setVersion 是稳定引用，无需进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeLetterId, detailQuery.data]);

  // 2) 新建草稿：进入页面即创建（保证"内容不会只存在于内存里"）。
  useEffect(() => {
    if (routeLetterId !== null) return;
    if (bootstrappedRef.current) return;
    if (currentUserId === null) return;
    const candidates = (usersQuery.data?.items ?? []).filter(
      (item) => !item.isSystem && item.id !== currentUserId,
    );
    if (candidates.length === 0) return;
    if (replyTo === null) {
      // 普通新信：默认收件人取第一个可写的用户；用户可在页面上改。
      setRecipientId((prev) => (prev.length > 0 ? prev : candidates[0].id));
      return;
    }
    bootstrappedRef.current = true;
    createMutation.mutate(
      { recipientId: candidates[0].id, envelopeType: DEFAULT_ENVELOPE, replyToId: replyTo },
      {
        onSuccess: (created: LetterDetail) => {
          setLetter(created);
          setSubject(created.subject ?? '');
          setContentMd(created.contentMd);
          setEnvelope(created.envelopeType ?? DEFAULT_ENVELOPE);
          setRecipientId(created.recipient.id);
          autosave.setVersion(created.version);
          navigate(`/letters/${created.id}/edit`, { replace: true });
        },
        onError: (error: unknown) => setNotice(readErrorMessage(error)),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeLetterId, currentUserId, replyTo, usersQuery.data]);

  /** 内容变化 → 触发 2s 防抖自动保存。 */
  const pushDraft = useCallback(
    (nextSubject: string, nextContent: string, nextEnvelope: EnvelopeType) => {
      if (letter === null) return;
      const payload: DraftPayload = {
        subject: nextSubject.length > 0 ? nextSubject : null,
        contentMd: nextContent,
        envelopeType: nextEnvelope,
      };
      autosave.scheduleSave(payload);
    },
    [autosave, letter],
  );

  /** 首次落草稿：若无 letter（普通新建），先 POST 建档再进入 PATCH 流程。 */
  const ensureLetter = useCallback(async (): Promise<LetterDetail | null> => {
    if (letter !== null) return letter;
    if (currentUserId === null || recipientId.length === 0) return null;
    const created = await createMutation.mutateAsync({
      recipientId,
      subject: subject.length > 0 ? subject : null,
      contentMd,
      envelopeType: envelope,
      replyToId: replyTo,
    });
    setLetter(created);
    autosave.setVersion(created.version);
    return created;
  }, [letter, currentUserId, recipientId, subject, contentMd, envelope, replyTo, createMutation, autosave]);

  /** 点击"封装"：先 flush 自动保存，再 seal。 */
  const handleSeal = useCallback(async () => {
    setSealError(null);
    try {
      const target = letter ?? (await ensureLetter());
      if (target === null) {
        setSealError('请先选择收信人');
        return;
      }
      const flushed = await autosave.flush();
      if (!flushed) {
        setSealError('还有内容未保存成功，请稍后再试');
        return;
      }
      // flush 后从最新 query 缓存读取版本，确保 expectedVersion 不过期。
      const latest = updateMutation.data ?? null;
      const expectedVersion = latest !== null && latest.id === target.id ? latest.version : version;
      const result = await sealMutation.mutateAsync({
        letterId: target.id,
        body: { expectedVersion, envelopeType: envelope },
      });
      navigate(`/letters/${result.letter.id}`);
    } catch (error) {
      setSealError(readErrorMessage(error));
    }
  }, [letter, ensureLetter, autosave, updateMutation.data, version, sealMutation, envelope, navigate]);

  /** 把冲突最新版本载入编辑器（用户显式选择）。 */
  const adoptConflict = useCallback(() => {
    if (conflictLetter === null) return;
    setLetter(conflictLetter);
    setSubject(conflictLetter.subject ?? '');
    setContentMd(conflictLetter.contentMd);
    setEnvelope(conflictLetter.envelopeType ?? DEFAULT_ENVELOPE);
    autosave.setVersion(conflictLetter.version);
    setConflictLetter(null);
  }, [conflictLetter, autosave]);

  const recipients = useMemo(
    () => (usersQuery.data?.items ?? []).filter((item) => !item.isSystem && item.id !== currentUserId),
    [usersQuery.data, currentUserId],
  );

  const readOnly = letter !== null && letter.status !== 'DRAFT';

  if (detailQuery.isError && routeLetterId !== null) {
    return (
      <EmptyState
        title="找不到这封信"
        description="它可能已被删除，或你没有查看权限。"
        action={
          <button type="button" className={styles.primary} onClick={() => navigate('/mailbox')}>
            回到信箱
          </button>
        }
      />
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>{routeLetterId === null && replyTo === null ? '写一封信' : '继续写'}</h1>
        <SaveIndicator
          status={autosave.status}
          lastSavedAt={autosave.lastSavedAt}
          errorMessage={autosave.errorMessage}
          onResolveConflict={adoptConflict}
          onRetry={() => {
            void autosave.retry();
          }}
        />
      </header>

      {letter !== null && letter.quote !== null ? (
        <QuoteBlock excerpt={letter.quote.excerpt} sourceLetterId={letter.quote.sourceLetterId} />
      ) : null}

      <LetterEditor
        subject={subject}
        contentMd={contentMd}
        readOnly={readOnly}
        onSubjectChange={(next: string) => {
          setSubject(next);
          pushDraft(next, contentMd, envelope);
        }}
        onContentChange={(next: string) => {
          setContentMd(next);
          pushDraft(subject, next, envelope);
        }}
      />

      <section className={styles.side}>
        <label className={styles.field}>
          <span className={styles.label}>收信人</span>
          <select
            className={styles.select}
            value={recipientId}
            disabled={letter !== null || readOnly}
            onChange={(event) => setRecipientId(event.target.value)}
          >
            {recipients.map((item) => (
              <option key={item.id} value={item.id}>
                {item.displayName}
                {item.city !== null ? ` · ${item.city}` : ''}
              </option>
            ))}
          </select>
        </label>

        <EnvelopePicker
          value={envelope}
          disabled={readOnly}
          onChange={(next: EnvelopeType) => {
            setEnvelope(next);
            pushDraft(subject, contentMd, next);
          }}
        />
      </section>

      {notice !== null ? (
        <p className={styles.notice} role="alert">
          {notice}
        </p>
      ) : null}
      {sealError !== null ? (
        <p className={styles.error} role="alert">
          {sealError}
        </p>
      ) : null}

      <footer className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            void handleSeal();
          }}
          disabled={sealMutation.isPending || contentMd.trim().length === 0}
          data-testid="seal-button"
        >
          {sealMutation.isPending ? '正在封装…' : '封装这封信'}
        </button>
        <button type="button" className={styles.ghost} onClick={() => navigate('/mailbox?box=drafts')}>
          稍后再写
        </button>
      </footer>
    </div>
  );
}
