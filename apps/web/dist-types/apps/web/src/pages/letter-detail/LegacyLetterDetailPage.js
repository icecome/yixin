import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { QuoteBlock } from '../../components/QuoteBlock/QuoteBlock';
import { RecallButton } from '../../components/RecallButton/RecallButton';
import { StatusBadge } from '../../components/StatusBadge/StatusBadge';
import { ThreadStrip } from '../../components/ThreadStrip/ThreadStrip';
import { useCountdown } from '../../features/delivery/useCountdown';
import { useLetterDetail, useLetterEvents, useOpenLetter, useRecallLetter, useThread, } from '../../features/letters/api';
import { formatEventType, formatFullDateTime } from '../../lib/format';
import { isNormalizedApiError, readErrorMessage } from '../../lib/http';
import styles from './LegacyLetterDetailPage.module.css';
/** 撤回失败原因 → 人话。 */
const RECALL_REASON_TEXT = {
    OPENED: '对方已经拆阅了这封信，撤回通道已关闭。',
    DELIVERED: '信已经送到对方信箱，无法再撤回。',
    STATE: '这封信当前的状态不支持撤回。',
    NOT_SEALED: '信件还没有封装，不需要撤回。',
};
/**
 * 信件详情页。
 */
export function LegacyLetterDetailPage() {
    const params = useParams();
    const letterId = params.id ?? null;
    const navigate = useNavigate();
    const detailQuery = useLetterDetail(letterId);
    const eventsQuery = useLetterEvents(letterId, letterId !== null);
    const threadQuery = useThread(letterId);
    const openMutation = useOpenLetter();
    const recallMutation = useRecallLetter();
    const [openError, setOpenError] = useState(null);
    const [recallError, setRecallError] = useState(null);
    const [recallNotice, setRecallNotice] = useState(null);
    const letter = detailQuery.data ?? null;
    const remaining = useCountdown(letter?.recallDeadlineAt ?? null, 1000, letter !== null && (letter.status === 'SENT' || letter.status === 'IN_TRANSIT'));
    const isRecipient = letter?.permissions.canOpen === true || letter?.permissions.canReply === true;
    const isOpened = letter !== null && letter.openedAt !== null;
    // 正文可见规则：自己写的信随时可见；作为收信人必须已拆阅（服务端在送达后即下发正文，
    // 但界面上仍以 openedAt 作为「被读过」的语义开关，避免未拆先读）。
    const showBody = letter !== null && (!isRecipient || isOpened);
    const queryClient = useQueryClient();
    const handleOpen = useCallback(async () => {
        if (letter === null)
            return;
        setOpenError(null);
        try {
            const result = await openMutation.mutateAsync({ letterId: letter.id });
            // 直接用解阅响应里的最新信件替换缓存，避免偶发重取延迟导致正文仍被遮住。
            queryClient.setQueriesData({ queryKey: ['letter', letter.id] }, () => result.letter);
            await detailQuery.refetch();
        }
        catch (error) {
            setOpenError(readErrorMessage(error));
        }
    }, [letter, openMutation, detailQuery, queryClient]);
    const handleRecall = useCallback(async () => {
        if (letter === null)
            return;
        setRecallError(null);
        setRecallNotice(null);
        try {
            const result = await recallMutation.mutateAsync({ letterId: letter.id });
            setRecallNotice(result.message);
            await detailQuery.refetch();
        }
        catch (error) {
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
        return _jsx(EmptyState, { title: "\u6CA1\u6709\u6307\u5B9A\u4FE1\u4EF6", description: "\u8BF7\u4ECE\u4FE1\u7BB1\u91CC\u9009\u4E00\u5C01\u3002" });
    }
    if (detailQuery.isLoading) {
        return _jsx("p", { className: styles.loading, children: "\u6B63\u5728\u53D6\u4FE1\u2026" });
    }
    if (detailQuery.isError || letter === null) {
        const message = detailQuery.isError ? readErrorMessage(detailQuery.error) : '信件不存在';
        return (_jsx(EmptyState, { title: "\u8FD9\u5C01\u4FE1\u6682\u65F6\u6253\u4E0D\u5F00", description: message, action: _jsx("button", { type: "button", className: styles.ghost, onClick: () => navigate('/mailbox'), children: "\u56DE\u5230\u4FE1\u7BB1" }) }));
    }
    const title = letter.subject !== null && letter.subject.length > 0 ? letter.subject : '（无题）';
    return (_jsxs("article", { className: styles.page, children: [_jsx("header", { className: styles.head, children: _jsxs("div", { className: styles.headMain, children: [_jsx("h1", { className: styles.title, children: title }), _jsxs("div", { className: styles.subline, children: [_jsx(StatusBadge, { status: letter.status }), _jsxs("span", { className: styles.route, children: [letter.sender.displayName, " \u2192 ", letter.recipient.displayName] }), _jsx("span", { className: styles.time, children: letter.sentAt !== null ? `寄出于 ${formatFullDateTime(letter.sentAt)}` : `创建于 ${formatFullDateTime(letter.createdAt)}` })] })] }) }), letter.quote !== null ? (_jsx(QuoteBlock, { excerpt: letter.quote.excerpt, sourceLetterId: letter.quote.sourceLetterId })) : null, letter.permissions.canOpen ? (_jsxs("section", { className: styles.openGate, "data-testid": "open-gate", children: [_jsxs("p", { className: styles.openHint, children: [letter.sender.displayName, " \u7684\u4FE1\u5230\u4E86\u3002\u62C6\u5F00\u5B83\uFF0C\u65F6\u95F4\u624D\u5F00\u59CB\u6D41\u52A8\u3002"] }), _jsx("button", { type: "button", className: styles.primary, onClick: () => {
                            void handleOpen();
                        }, disabled: openMutation.isPending, "data-testid": "open-button", children: openMutation.isPending ? '正在拆开…' : '拆阅' }), openError !== null ? (_jsx("p", { className: styles.error, role: "alert", children: openError })) : null] })) : null, showBody ? (_jsx("div", { className: styles.paper, "data-testid": "letter-body", children: letter.contentMd.split('\n').map((line, index) => line.trim().length === 0 ? (_jsx("p", { className: styles.blank, "aria-hidden": "true" }, `blank-${index}`)) : (_jsx("p", { className: styles.line, children: line }, `line-${index}`))) })) : isRecipient ? (_jsx("p", { className: styles.sealedHint, children: "\u5C01\u4FE1\u8FD8\u5408\u7740\uFF0C\u7B49\u5B83\u5728\u5408\u9002\u7684\u65F6\u5019\u5C55\u5F00\u3002" })) : null, letter.permissions.canViewReceipt && letter.openedAt !== null ? (_jsxs("p", { className: styles.receipt, "data-testid": "read-receipt", children: ["\u5BF9\u65B9\u5DF2\u4E8E ", formatFullDateTime(letter.openedAt), " \u62C6\u9605"] })) : null, letter.status === 'SENT' || letter.status === 'IN_TRANSIT' ? (_jsxs("section", { className: styles.recallSection, children: [_jsx(RecallButton, { permissions: letter.permissions, remainingSeconds: remaining, onRecall: () => {
                            void handleRecall();
                        }, pending: recallMutation.isPending, errorMessage: recallError, successMessage: recallNotice }), letter.etaAt !== null ? (_jsxs("p", { className: styles.eta, children: ["\u9884\u8BA1 ", formatFullDateTime(letter.etaAt), " \u62B5\u8FBE"] })) : null] })) : null, _jsxs("section", { className: styles.actions, children: [letter.permissions.canEdit ? (_jsx("button", { type: "button", className: styles.primary, onClick: () => navigate(`/letters/${letter.id}/edit`), children: "\u7EE7\u7EED\u7F16\u8F91" })) : null, letter.permissions.canSeal ? (_jsx("button", { type: "button", className: styles.primary, onClick: () => navigate(`/seal/${letter.id}`), children: "\u53BB\u5C01\u88C5" })) : null, letter.permissions.canSend ? (_jsx("button", { type: "button", className: styles.primary, onClick: () => navigate(`/seal/${letter.id}`), children: "\u5BC4\u51FA\u8FD9\u5C01\u4FE1" })) : null, letter.permissions.canReply ? (_jsx("button", { type: "button", className: styles.primary, onClick: () => navigate(`/compose?replyTo=${letter.id}`), "data-testid": "reply-button", children: "\u56DE\u4FE1" })) : null, letter.permissions.canRecall ? (_jsx("button", { type: "button", className: styles.ghost, onClick: () => {
                            void handleRecall();
                        }, disabled: recallMutation.isPending, children: "\u64A4\u56DE" })) : null] }), _jsxs("section", { className: styles.section, "aria-labelledby": "thread-heading", children: [_jsx("h2", { id: "thread-heading", className: styles.sectionTitle, children: "\u8FD9\u4E00\u4E32\u4FE1" }), threadItems.length === 0 ? (_jsx(EmptyState, { title: "\u8FD9\u4E00\u4E32\u4FE1\u8FD8\u53EA\u6709\u4E00\u5C01", description: "\u7B49\u5BF9\u65B9\u62C6\u9605\u540E\u56DE\u4FE1\uFF0C\u8FD9\u91CC\u4F1A\u957F\u51FA\u7B2C\u4E8C\u5C01\uFF0C\u628A\u4F60\u4EEC\u7684\u8BDD\u63A5\u8D77\u6765\u3002" })) : (_jsx(ThreadStrip, { items: threadItems, currentLetterId: letter.id }))] }), _jsxs("section", { className: styles.section, "aria-labelledby": "events-heading", children: [_jsx("h2", { id: "events-heading", className: styles.sectionTitle, children: "\u8FD9\u5C01\u4FE1\u8D70\u8FC7\u7684\u8DEF" }), events.length === 0 ? (_jsx("p", { className: styles.emptyEvents, children: "\u8FD8\u6CA1\u6709\u53EF\u4F9B\u56DE\u987E\u7684\u8282\u70B9\u3002" })) : (_jsx("ol", { className: styles.timeline, children: events.map((event) => (_jsxs("li", { className: styles.timelineItem, children: [_jsx("span", { className: styles.timelineTime, children: formatFullDateTime(event.occurredAt) }), _jsx("span", { className: styles.timelineType, children: formatEventType(String(event.type)) })] }, event.id))) }))] })] }));
}
