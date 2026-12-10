import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
    const params = useParams();
    const navigate = useNavigate();
    const authenticated = useIsAuthenticated();
    const letterNo = params.letterNo !== undefined ? normalizeLetterNo(params.letterNo) : null;
    // 公共视图兜底（未登录也能看单封）；登录态同时拉取参与者信息。
    const publicQuery = usePublicLetter(letterNo);
    const mineQuery = useMeLetter(letterNo, authenticated);
    const threadQuery = useMeThread(letterNo, authenticated && mineQuery.data?.canViewThread === true);
    const copyNumber = useCallback(async () => {
        if (letterNo === null)
            return;
        try {
            await navigator.clipboard.writeText(letterNo);
        }
        catch {
            // 剪贴板不可用时静默失败：编号本身已在页面上可见可选中
        }
    }, [letterNo]);
    if (letterNo === null || letterNo.length === 0) {
        return (_jsxs("div", { className: styles.statePage, children: [_jsx("h1", { className: styles.stateTitle, children: "\u6CA1\u6709\u6307\u5B9A\u7F16\u53F7" }), _jsx("p", { className: styles.stateLead, children: "\u8BF7\u4ECE\u9996\u9875\u51ED\u7F16\u53F7\u67E5\u4FE1\uFF0C\u6216\u6253\u5F00\u6536\u5230\u7684\u4FE1\u4EF6\u94FE\u63A5\u3002" }), _jsx(Link, { to: "/find", className: styles.outline, children: "\u51ED\u7F16\u53F7\u67E5\u4FE1" })] }));
    }
    const { letterSize } = useLetterSize();
    const { letterLayout } = useLetterLayout();
    const loading = publicQuery.isLoading || (authenticated && mineQuery.isLoading);
    if (loading) {
        return _jsx(SkeletonDetail, {});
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
        return (_jsxs("div", { className: styles.statePage, children: [_jsx("h1", { className: styles.stateTitle, children: "\u8FD9\u5C01\u4FE1\u6682\u65F6\u6253\u4E0D\u5F00" }), _jsx("p", { className: styles.stateLead, children: message }), _jsxs("div", { className: styles.stateActions, children: [_jsx(Link, { to: "/find", className: styles.outline, children: "\u91CD\u65B0\u8F93\u5165\u7F16\u53F7" }), _jsx("button", { type: "button", className: styles.ghost, onClick: () => navigate('/'), children: "\u56DE\u5230\u9996\u9875" })] })] }));
    }
    const isParticipant = mineData?.isParticipant === true;
    const threadItems = threadQuery.data?.items ?? [];
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsxs("div", { className: styles.headMain, children: [_jsx("h1", { className: styles.title, children: view.title }), _jsxs("div", { className: styles.subline, children: [_jsx("span", { className: styles.mono, children: view.letterNo }), _jsxs("span", { className: styles.route, children: [view.fromEmail, " \u2192 ", view.toEmail] }), _jsx("span", { className: styles.time, children: formatFullDateTime(view.createdAt) })] })] }), _jsx("button", { type: "button", className: styles.outline, onClick: () => void copyNumber(), children: "\u590D\u5236\u7F16\u53F7" })] }), _jsxs("div", { className: styles.layout, children: [_jsx(LetterPaper, { title: view.title, contentHtml: view.contentHtml ?? '', contentText: view.contentText, signature: view.signature, createdAt: view.createdAt, toEmail: view.toEmail, attachments: view.attachments, letterSize: letterSize, letterLayout: letterLayout, paperId: DEFAULT_PAPER_ID }), _jsxs("aside", { className: styles.side, children: [_jsxs("div", { className: styles.metaCard, children: [_jsxs("dl", { className: styles.metaList, children: [_jsx("dt", { children: "\u4FE1\u4EF6\u7F16\u53F7" }), _jsx("dd", { className: styles.mono, children: view.letterNo }), _jsx("dt", { children: "\u53D1\u4EF6\u90AE\u7BB1" }), _jsx("dd", { children: view.fromEmail }), _jsx("dt", { children: "\u6536\u4EF6\u90AE\u7BB1" }), _jsx("dd", { children: view.toEmail }), _jsx("dt", { children: "\u5BC4\u51FA\u65F6\u95F4" }), _jsx("dd", { children: formatFullDateTime(view.createdAt) })] }), _jsx("p", { className: styles.scopeNote, children: view.scopeNotice })] }), isParticipant ? (_jsxs("div", { className: styles.threadCard, children: [_jsxs("h2", { className: styles.threadTitle, children: ["\u4E0E ", threadQuery.data?.otherEmail ?? '对方', " \u7684\u5F80\u6765", threadItems.length > 0 ? `（${threadItems.length} 封）` : ''] }), threadItems.length === 0 ? (_jsx("p", { className: styles.hint, children: "\u8FD9\u4E00\u4E32\u4FE1\u8FD8\u53EA\u6709\u4E00\u5C01\u3002" })) : (_jsx("ul", { className: styles.threadList, children: threadItems.map((item) => (_jsx("li", { className: styles.threadItem, children: _jsxs(Link, { to: `/letter/${encodeURIComponent(item.letterNo)}`, className: styles.threadLink, children: [_jsx("span", { className: styles.mono, children: item.letterNo }), _jsx("span", { className: styles.threadTitleText, children: item.title }), _jsx("span", { className: styles.threadTime, children: formatFullDateTime(item.createdAt) })] }) }, item.letterNo))) })), _jsx(Link, { to: `/compose?replyTo=${encodeURIComponent(view.letterNo)}`, className: styles.primary, children: "\u56DE\u4E00\u5C01\u4FE1" })] })) : null] })] })] }));
}
