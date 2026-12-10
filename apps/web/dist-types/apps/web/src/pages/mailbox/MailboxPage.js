import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * MailboxPage：信箱（本轮只有 收件 / 寄出 / 草稿 三个 tab，F-09 五 tab 不在本范围内）。
 */
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BoxKind } from '@chisu/shared-types';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { SkeletonList } from '../../components/Skeleton/Skeleton';
import { LetterCard } from '../../components/LetterCard/LetterCard';
import { useLetterList } from '../../features/letters/api';
import { useSessionStore } from '../../features/session/session-store';
import { readErrorMessage } from '../../lib/http';
import styles from './MailboxPage.module.css';
/** 三个 tab 定义。 */
const TABS = [
    {
        key: BoxKind.INBOX,
        label: '收件',
        emptyTitle: '收件箱还是空的',
        emptyDescription: '等一封信抵达，或者先写一封寄出去——回信总在寄出之后。',
    },
    {
        key: BoxKind.SENT,
        label: '寄出',
        emptyTitle: '还没有寄出的信',
        emptyDescription: '写好的信封装后寄出，它会在路上走一段，再抵达对方的信箱。',
    },
    {
        key: BoxKind.DRAFTS,
        label: '草稿',
        emptyTitle: '没有未完成的草稿',
        emptyDescription: '写下的字会自动保存，即使关掉页面再回来，它们也还在原处。',
    },
];
function parseBox(raw) {
    if (raw === BoxKind.SENT)
        return BoxKind.SENT;
    if (raw === BoxKind.DRAFTS)
        return BoxKind.DRAFTS;
    return BoxKind.INBOX;
}
/**
 * 信箱页。
 */
export function MailboxPage() {
    const [search, setSearch] = useSearchParams();
    const box = parseBox(search.get('box'));
    const currentUserId = useSessionStore((state) => state.userId);
    const listQuery = useLetterList({ box, limit: 20 }, currentUserId !== null);
    const activeTab = TABS.find((tab) => tab.key === box) ?? TABS[0];
    const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data]);
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsx("h1", { className: styles.title, children: "\u4FE1\u7BB1" }), _jsx("nav", { className: styles.tabs, "aria-label": "\u4FE1\u7BB1\u5206\u7C7B", children: TABS.map((tab) => {
                            const active = tab.key === box;
                            return (_jsx("button", { type: "button", role: "tab", "aria-selected": active, className: active ? `${styles.tab} ${styles.tabActive}` : styles.tab, onClick: () => setSearch({ box: tab.key }), "data-testid": `tab-${tab.key}`, children: tab.label }, tab.key));
                        }) })] }), listQuery.isLoading ? _jsx(SkeletonList, { count: 4 }) : null, listQuery.isError ? (_jsx("p", { className: styles.error, role: "alert", children: readErrorMessage(listQuery.error) })) : null, !listQuery.isLoading && !listQuery.isError && items.length === 0 ? (_jsx(EmptyState, { title: activeTab.emptyTitle, description: activeTab.emptyDescription, action: _jsx(Link, { to: "/compose", className: styles.cta, children: "\u5199\u4E00\u5C01\u4FE1" }) })) : null, items.length > 0 ? (_jsx("ul", { className: styles.list, "data-testid": "letter-list", children: items.map((letter) => (_jsx("li", { className: styles.item, children: _jsx(LetterCard, { letter: letter, perspective: box === BoxKind.INBOX ? 'recipient' : 'sender' }) }, letter.id))) })) : null] }));
}
