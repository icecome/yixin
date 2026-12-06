import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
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
    const params = useParams();
    const letterId = params.id ?? null;
    const navigate = useNavigate();
    const detailQuery = useLetterDetail(letterId);
    const sealMutation = useSealLetter();
    const sendMutation = useSendLetter();
    const recallMutation = useRecallLetter();
    const [sealResult, setSealResult] = useState(null);
    const [sendResult, setSendResult] = useState(null);
    const [errorMessage, setErrorMessage] = useState(null);
    const [recallMessage, setRecallMessage] = useState(null);
    const [recallError, setRecallError] = useState(null);
    const letter = sendResult?.letter ?? sealResult?.letter ?? detailQuery.data ?? null;
    const breakdown = useMemo(() => {
        if (sealResult !== null)
            return sealResult.eta.breakdown;
        return letter?.etaBreakdown ?? null;
    }, [sealResult, letter]);
    const explainLines = useMemo(() => sealResult?.eta.explainLines ?? [], [sealResult]);
    const deadline = letter?.recallDeadlineAt ?? null;
    const canCountDown = letter !== null && (letter.status === 'SENT' || letter.status === 'IN_TRANSIT');
    const remaining = useCountdown(deadline, 1000, canCountDown);
    const handleSeal = useCallback(async () => {
        if (letter === null)
            return;
        setErrorMessage(null);
        try {
            const result = await sealMutation.mutateAsync({
                letterId: letter.id,
                body: { expectedVersion: letter.version, envelopeType: letter.envelopeType ?? undefined },
            });
            setSealResult(result);
        }
        catch (error) {
            setErrorMessage(readErrorMessage(error));
        }
    }, [letter, sealMutation]);
    const handleSend = useCallback(async () => {
        if (letter === null)
            return;
        setErrorMessage(null);
        try {
            const result = await sendMutation.mutateAsync({
                letterId: letter.id,
                expectedVersion: letter.version,
            });
            setSendResult(result);
        }
        catch (error) {
            setErrorMessage(readErrorMessage(error));
        }
    }, [letter, sendMutation]);
    const handleRecall = useCallback(async () => {
        if (letter === null)
            return;
        setRecallError(null);
        setRecallMessage(null);
        try {
            const result = await recallMutation.mutateAsync({ letterId: letter.id });
            setRecallMessage(result.message);
            navigate(`/letters/${result.letter.id}`);
        }
        catch (error) {
            setRecallError(readErrorMessage(error));
        }
    }, [letter, recallMutation, navigate]);
    if (letterId === null) {
        return _jsx(EmptyState, { title: "\u6CA1\u6709\u6307\u5B9A\u4FE1\u4EF6", description: "\u8BF7\u4ECE\u4FE1\u7BB1\u4E2D\u6253\u5F00\u4E00\u5C01\u4FE1\u3002" });
    }
    if (detailQuery.isError) {
        return _jsx(EmptyState, { title: "\u627E\u4E0D\u5230\u8FD9\u5C01\u4FE1", description: readErrorMessage(detailQuery.error) });
    }
    if (letter === null) {
        return _jsx("p", { className: styles.loading, children: "\u6B63\u5728\u53D6\u4FE1\u2026" });
    }
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsx("h1", { className: styles.title, children: letter.subject !== null && letter.subject.length > 0 ? letter.subject : '（无题）' }), _jsx(StatusBadge, { status: letter.status })] }), _jsxs("dl", { className: styles.meta, children: [_jsxs("div", { className: styles.metaRow, children: [_jsx("dt", { children: "\u6536\u4FE1\u4EBA" }), _jsxs("dd", { children: [letter.recipient.displayName, letter.recipient.city !== null && letter.recipient.city !== undefined ? ` · ${letter.recipient.city}` : ''] })] }), _jsxs("div", { className: styles.metaRow, children: [_jsx("dt", { children: "\u4FE1\u5C01" }), _jsx("dd", { children: letter.envelopeType ?? '未选择' })] }), letter.sealedAt !== null ? (_jsxs("div", { className: styles.metaRow, children: [_jsx("dt", { children: "\u5C01\u88C5\u4E8E" }), _jsx("dd", { children: formatDateTime(letter.sealedAt) })] })) : null, letter.sentAt !== null ? (_jsxs("div", { className: styles.metaRow, children: [_jsx("dt", { children: "\u5BC4\u51FA\u4E8E" }), _jsx("dd", { children: formatDateTime(letter.sentAt) })] })) : null, sendResult !== null ? (_jsxs("div", { className: styles.metaRow, children: [_jsx("dt", { children: "\u9884\u8BA1\u9001\u8FBE" }), _jsx("dd", { children: sendResult.delivery.etaText })] })) : null] }), breakdown !== null ? (_jsx(EtaBreakdown, { breakdown: breakdown, explainLines: explainLines, etaAt: letter.etaAt, etaText: sendResult?.delivery.etaText ?? null })) : (_jsx("p", { className: styles.hint, children: "\u5C01\u88C5\u540E\u5373\u53EF\u770B\u5230\u6295\u9012\u65F6\u95F4\u4F9D\u636E\u3002" })), errorMessage !== null ? (_jsx("p", { className: styles.error, role: "alert", children: errorMessage })) : null, _jsxs("footer", { className: styles.actions, children: [letter.status === 'DRAFT' ? (_jsx("button", { type: "button", className: styles.primary, onClick: () => {
                            void handleSeal();
                        }, disabled: sealMutation.isPending || letter.contentMd.trim().length === 0, "data-testid": "confirm-seal", children: sealMutation.isPending ? '正在封装…' : '确认封装' })) : null, letter.status === 'SEALED' ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: styles.primary, onClick: () => {
                                    void handleSend();
                                }, disabled: sendMutation.isPending, "data-testid": "send-button", children: sendMutation.isPending ? '正在寄出…' : '寄出' }), _jsx("button", { type: "button", className: styles.ghost, onClick: () => navigate(`/letters/${letter.id}/edit`), children: "\u9000\u56DE\u7F16\u8F91" })] })) : null, letter.status === 'SENT' || letter.status === 'IN_TRANSIT' ? (_jsx(RecallButton, { permissions: letter.permissions, remainingSeconds: remaining, onRecall: () => {
                            void handleRecall();
                        }, pending: recallMutation.isPending, errorMessage: recallError, successMessage: recallMessage })) : null, _jsx("button", { type: "button", className: styles.ghost, onClick: () => navigate(`/letters/${letter.id}`), children: "\u67E5\u770B\u4FE1\u4EF6" })] })] }));
}
