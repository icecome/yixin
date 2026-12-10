import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
import { EnvelopePicker } from '../../components/EnvelopePicker/EnvelopePicker';
import { LetterEditor } from '../../components/LetterEditor/LetterEditor';
import { QuoteBlock } from '../../components/QuoteBlock/QuoteBlock';
import { SaveIndicator } from '../../components/SaveIndicator/SaveIndicator';
import { useCreateLetter, useLetterDetail, useSealLetter, useUpdateDraft } from '../../features/letters/api';
import { useDevUsers } from '../../features/session/use-session';
import { useAutosave } from '../../features/letters/useAutosave';
import { readErrorMessage } from '../../lib/http';
import { useSessionStore } from '../../features/session/session-store';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import styles from './LegacyComposePage.module.css';
/** 默认信封。 */
const DEFAULT_ENVELOPE = 'LINEN';
/**
 * 写信页。
 */
export function LegacyComposePage() {
    const params = useParams();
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
    const [letter, setLetter] = useState(null);
    const [subject, setSubject] = useState('');
    const [contentMd, setContentMd] = useState('');
    const [envelope, setEnvelope] = useState(DEFAULT_ENVELOPE);
    const [recipientId, setRecipientId] = useState('');
    const [notice, setNotice] = useState(null);
    const [sealError, setSealError] = useState(null);
    const [conflictLetter, setConflictLetter] = useState(null);
    const bootstrappedRef = useRef(false);
    const version = letter?.version ?? 0;
    /** 保存成功：同步本地状态。 */
    const handleSaved = useCallback((saved) => {
        setLetter(saved);
    }, []);
    const handleConflict = useCallback((latest) => {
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
        if (routeLetterId === null)
            return;
        const loaded = detailQuery.data;
        if (loaded === undefined || loaded === null)
            return;
        if (letter !== null && letter.id === loaded.id && letter.version >= loaded.version)
            return;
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
        if (routeLetterId !== null)
            return;
        if (bootstrappedRef.current)
            return;
        if (currentUserId === null)
            return;
        const candidates = (usersQuery.data?.items ?? []).filter((item) => !item.isSystem && item.id !== currentUserId);
        if (candidates.length === 0)
            return;
        if (replyTo === null) {
            // 普通新信：默认收件人取第一个可写的用户；用户可在页面上改。
            setRecipientId((prev) => (prev.length > 0 ? prev : candidates[0].id));
            return;
        }
        bootstrappedRef.current = true;
        createMutation.mutate({ recipientId: candidates[0].id, envelopeType: DEFAULT_ENVELOPE, replyToId: replyTo }, {
            onSuccess: (created) => {
                setLetter(created);
                setSubject(created.subject ?? '');
                setContentMd(created.contentMd);
                setEnvelope(created.envelopeType ?? DEFAULT_ENVELOPE);
                setRecipientId(created.recipient.id);
                autosave.setVersion(created.version);
                navigate(`/letters/${created.id}/edit`, { replace: true });
            },
            onError: (error) => setNotice(readErrorMessage(error)),
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeLetterId, currentUserId, replyTo, usersQuery.data]);
    /** 内容变化 → 触发 2s 防抖自动保存。 */
    const pushDraft = useCallback((nextSubject, nextContent, nextEnvelope) => {
        if (letter === null)
            return;
        const payload = {
            subject: nextSubject.length > 0 ? nextSubject : null,
            contentMd: nextContent,
            envelopeType: nextEnvelope,
        };
        autosave.scheduleSave(payload);
    }, [autosave, letter]);
    /** 首次落草稿：若无 letter（普通新建），先 POST 建档再进入 PATCH 流程。 */
    const ensureLetter = useCallback(async () => {
        if (letter !== null)
            return letter;
        if (currentUserId === null || recipientId.length === 0)
            return null;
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
        }
        catch (error) {
            setSealError(readErrorMessage(error));
        }
    }, [letter, ensureLetter, autosave, updateMutation.data, version, sealMutation, envelope, navigate]);
    /** 把冲突最新版本载入编辑器（用户显式选择）。 */
    const adoptConflict = useCallback(() => {
        if (conflictLetter === null)
            return;
        setLetter(conflictLetter);
        setSubject(conflictLetter.subject ?? '');
        setContentMd(conflictLetter.contentMd);
        setEnvelope(conflictLetter.envelopeType ?? DEFAULT_ENVELOPE);
        autosave.setVersion(conflictLetter.version);
        setConflictLetter(null);
    }, [conflictLetter, autosave]);
    const recipients = useMemo(() => (usersQuery.data?.items ?? []).filter((item) => !item.isSystem && item.id !== currentUserId), [usersQuery.data, currentUserId]);
    const readOnly = letter !== null && letter.status !== 'DRAFT';
    if (detailQuery.isError && routeLetterId !== null) {
        return (_jsx(EmptyState, { title: "\u627E\u4E0D\u5230\u8FD9\u5C01\u4FE1", description: "\u5B83\u53EF\u80FD\u5DF2\u88AB\u5220\u9664\uFF0C\u6216\u4F60\u6CA1\u6709\u67E5\u770B\u6743\u9650\u3002", action: _jsx("button", { type: "button", className: styles.primary, onClick: () => navigate('/mailbox'), children: "\u56DE\u5230\u4FE1\u7BB1" }) }));
    }
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsx("h1", { className: styles.title, children: routeLetterId === null && replyTo === null ? '写一封信' : '继续写' }), _jsx(SaveIndicator, { status: autosave.status, lastSavedAt: autosave.lastSavedAt, errorMessage: autosave.errorMessage, onResolveConflict: adoptConflict, onRetry: () => {
                            void autosave.retry();
                        } })] }), letter !== null && letter.quote !== null ? (_jsx(QuoteBlock, { excerpt: letter.quote.excerpt, sourceLetterId: letter.quote.sourceLetterId })) : null, _jsx(LetterEditor, { subject: subject, contentMd: contentMd, readOnly: readOnly, onSubjectChange: (next) => {
                    setSubject(next);
                    pushDraft(next, contentMd, envelope);
                }, onContentChange: (next) => {
                    setContentMd(next);
                    pushDraft(subject, next, envelope);
                } }), _jsxs("section", { className: styles.side, children: [_jsxs("label", { className: styles.field, children: [_jsx("span", { className: styles.label, children: "\u6536\u4FE1\u4EBA" }), _jsx("select", { className: styles.select, value: recipientId, disabled: letter !== null || readOnly, onChange: (event) => setRecipientId(event.target.value), children: recipients.map((item) => (_jsxs("option", { value: item.id, children: [item.displayName, item.city !== null ? ` · ${item.city}` : ''] }, item.id))) })] }), _jsx(EnvelopePicker, { value: envelope, disabled: readOnly, onChange: (next) => {
                            setEnvelope(next);
                            pushDraft(subject, contentMd, next);
                        } })] }), notice !== null ? (_jsx("p", { className: styles.notice, role: "alert", children: notice })) : null, sealError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: sealError })) : null, _jsxs("footer", { className: styles.actions, children: [_jsx("button", { type: "button", className: styles.primary, onClick: () => {
                            void handleSeal();
                        }, disabled: sealMutation.isPending || contentMd.trim().length === 0, "data-testid": "seal-button", children: sealMutation.isPending ? '正在封装…' : '封装这封信' }), _jsx("button", { type: "button", className: styles.ghost, onClick: () => navigate('/mailbox?box=drafts'), children: "\u7A0D\u540E\u518D\u5199" })] })] }));
}
