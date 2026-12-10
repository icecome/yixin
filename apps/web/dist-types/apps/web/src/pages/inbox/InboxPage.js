import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 我的邮箱：按当前账号邮箱查看全部往来信件。
 *
 * 数据来源 `GET /me/letters`，服务端按登录态邮箱过滤，
 * 前端只负责方向筛选与关键字搜索（不参与权限判定）。
 */
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState/EmptyState';
import { SkeletonList } from '../../components/Skeleton/Skeleton';
import { formatFullDateTime } from '../../lib/format';
import { readErrorMessage } from '../../lib/http';
import { useMeLetters } from '../../features/letters/public-api';
import styles from './InboxPage.module.css';
const DIRECTION_LABELS = [
    { key: 'all', label: '全部' },
    { key: 'in', label: '收到' },
    { key: 'out', label: '发出' },
];
/**
 * 我的邮箱页。
 */
export function InboxPage() {
    const [direction, setDirection] = useState('all');
    const [keyword, setKeyword] = useState('');
    const [appliedKeyword, setAppliedKeyword] = useState('');
    const listQuery = useMeLetters({ direction, q: appliedKeyword, limit: 50 });
    const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data]);
    const email = listQuery.data?.email ?? '';
    const handleSearch = useCallback((event) => {
        event.preventDefault();
        setAppliedKeyword(keyword);
    }, [keyword]);
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsxs("div", { children: [_jsx("h1", { className: styles.title, children: "\u6211\u7684\u90AE\u7BB1" }), _jsx("p", { className: styles.lead, children: email.length > 0 ? `按 ${email} 查看全部发出与收到信件。` : '按当前账号邮箱查看往来信件。' })] }), _jsx(Link, { to: "/compose", className: styles.primary, children: "\u5199\u4E00\u5C01\u4FE1" })] }), _jsxs("div", { className: styles.filters, children: [_jsxs("form", { className: styles.searchForm, onSubmit: handleSearch, role: "search", children: [_jsx("label", { className: "visually-hidden", htmlFor: "letter-search", children: "\u641C\u7D22\u4FE1\u4EF6" }), _jsx("input", { id: "letter-search", className: styles.search, value: keyword, placeholder: "\u641C\u7D22\u7F16\u53F7\u3001\u5BF9\u65B9\u90AE\u7BB1\u3001\u6807\u9898\u6216\u6B63\u6587", onChange: (event) => setKeyword(event.target.value) }), _jsx("button", { type: "submit", className: styles.outline, children: "\u641C\u7D22" })] }), _jsx("div", { className: styles.segments, role: "group", "aria-label": "\u65B9\u5411\u7B5B\u9009", children: DIRECTION_LABELS.map((item) => (_jsx("button", { type: "button", className: direction === item.key ? `${styles.segment} ${styles.segmentActive}` : styles.segment, "aria-pressed": direction === item.key, onClick: () => setDirection(item.key), children: item.label }, item.key))) })] }), listQuery.isLoading ? _jsx(SkeletonList, { count: 4 }) : null, listQuery.isError ? (_jsx("p", { className: styles.error, role: "alert", children: readErrorMessage(listQuery.error) })) : null, !listQuery.isLoading && !listQuery.isError && items.length === 0 ? (_jsx(EmptyState, { title: "\u8FD9\u4E2A\u90AE\u7BB1\u8FD8\u6CA1\u6709\u5F80\u6765\u4FE1\u4EF6", description: "\u5199\u4E00\u5C01\u4FE1\u5F00\u59CB\u5F80\u6765\uFF0C\u6216\u7B49\u5F85\u522B\u4EBA\u5199\u7ED9\u4F60\u7684\u6765\u4FE1\u3002", action: _jsx(Link, { to: "/compose", className: styles.primary, children: "\u5199\u4E00\u5C01\u4FE1" }) })) : null, items.length > 0 ? (_jsx("ul", { className: styles.list, "data-testid": "me-letter-list", children: items.map((item) => (_jsx("li", { children: _jsxs(Link, { to: `/letter/${encodeURIComponent(item.letterNo)}`, className: styles.card, children: [_jsxs("div", { className: styles.cardMain, children: [_jsxs("div", { className: styles.cardMeta, children: [_jsx("span", { className: item.direction === 'in' ? `${styles.chip} ${styles.chipIn}` : styles.chip, children: item.direction === 'in' ? '收到' : '发出' }), _jsx("span", { className: styles.mono, children: item.letterNo })] }), _jsx("h2", { className: styles.cardTitle, children: item.title }), _jsx("p", { className: styles.cardPreview, children: item.preview }), _jsxs("div", { className: styles.cardMeta, children: [_jsxs("span", { children: ["\u5BF9\u65B9\uFF1A", item.otherEmail] }), _jsx("span", { className: styles.mono, children: formatFullDateTime(item.createdAt) })] })] }), _jsx("span", { className: styles.cardSide, children: "\u67E5\u770B\u4FE1\u4EF6" })] }) }, item.letterNo))) })) : null] }));
}
