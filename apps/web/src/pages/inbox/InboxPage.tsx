/**
 * 我的邮箱：按当前账号邮箱查看全部往来信件。
 *
 * 数据来源 `GET /me/letters`，服务端按登录态邮箱过滤，
 * 前端只负责方向筛选与关键字搜索（不参与权限判定）。
 */
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import type { MeLetterSummary } from '@chisu/shared-types';

import { EmptyState } from '../../components/EmptyState/EmptyState';
import { SkeletonList } from '../../components/Skeleton/Skeleton';
import { formatFullDateTime } from '../../lib/format';
import { readErrorMessage } from '../../lib/http';
import { useMeLetters } from '../../features/letters/public-api';
import styles from './InboxPage.module.css';

type Direction = 'all' | 'in' | 'out';

const DIRECTION_LABELS: Array<{ key: Direction; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'in', label: '收到' },
  { key: 'out', label: '发出' },
];

/**
 * 我的邮箱页。
 */
export function InboxPage() {
  const [direction, setDirection] = useState<Direction>('all');
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');

  const listQuery = useMeLetters({ direction, q: appliedKeyword, limit: 50 });
  const items = useMemo<MeLetterSummary[]>(() => listQuery.data?.items ?? [], [listQuery.data]);
  const email = listQuery.data?.email ?? '';

  const handleSearch = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setAppliedKeyword(keyword);
    },
    [keyword],
  );

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div>
          <h1 className={styles.title}>我的邮箱</h1>
          <p className={styles.lead}>
            {email.length > 0 ? `按 ${email} 查看全部发出与收到信件。` : '按当前账号邮箱查看往来信件。'}
          </p>
        </div>
        <Link to="/compose" className={styles.primary}>
          写一封信
        </Link>
      </header>

      <div className={styles.filters}>
        <form className={styles.searchForm} onSubmit={handleSearch} role="search">
          <label className="visually-hidden" htmlFor="letter-search">
            搜索信件
          </label>
          <input
            id="letter-search"
            className={styles.search}
            value={keyword}
            placeholder="搜索编号、对方邮箱、标题或正文"
            onChange={(event) => setKeyword(event.target.value)}
          />
          <button type="submit" className={styles.outline}>
            搜索
          </button>
        </form>

        <div className={styles.segments} role="group" aria-label="方向筛选">
          {DIRECTION_LABELS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={direction === item.key ? `${styles.segment} ${styles.segmentActive}` : styles.segment}
              aria-pressed={direction === item.key}
              onClick={() => setDirection(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {listQuery.isLoading ? <SkeletonList count={4} /> : null}

      {listQuery.isError ? (
        <p className={styles.error} role="alert">
          {readErrorMessage(listQuery.error)}
        </p>
      ) : null}

      {!listQuery.isLoading && !listQuery.isError && items.length === 0 ? (
        <EmptyState
          title="这个邮箱还没有往来信件"
          description="写一封信开始往来，或等待别人写给你的来信。"
          action={
            <Link to="/compose" className={styles.primary}>
              写一封信
            </Link>
          }
        />
      ) : null}

      {items.length > 0 ? (
        <ul className={styles.list} data-testid="me-letter-list">
          {items.map((item) => (
            <li key={item.letterNo}>
              <Link to={`/letter/${encodeURIComponent(item.letterNo)}`} className={styles.card}>
                <div className={styles.cardMain}>
                  <div className={styles.cardMeta}>
                    <span className={item.direction === 'in' ? `${styles.chip} ${styles.chipIn}` : styles.chip}>
                      {item.direction === 'in' ? '收到' : '发出'}
                    </span>
                    <span className={styles.mono}>{item.letterNo}</span>
                  </div>
                  <h2 className={styles.cardTitle}>{item.title}</h2>
                  <p className={styles.cardPreview}>{item.preview}</p>
                  <div className={styles.cardMeta}>
                    <span>对方：{item.otherEmail}</span>
                    <span className={styles.mono}>{formatFullDateTime(item.createdAt)}</span>
                  </div>
                </div>
                <span className={styles.cardSide}>查看信件</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
