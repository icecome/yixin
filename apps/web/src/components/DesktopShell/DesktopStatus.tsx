/**
 * 桌面右上角状态浮层（PRD P1-02）。
 *
 * 三项数据全部来自 `GET /letters?box=sent`：在途信件数、最近一封的预计送达时间、
 * 连接状态。之所以复用信件列表而不是新开一个统计接口，是因为桌面壳已经在登录态
 * 下挂着这个查询（启动菜单的「信箱」入口带未读数），再开一条会重复请求同一份数据。
 *
 * 访客态整块不渲染：没有登录就没有信件，渲染「0 封在途」是在编造数据。
 *
 * 浮层对读屏隐藏（`aria-hidden`）：它是桌面装饰性的环境信息，不是操作入口，
 * 每一项在信箱页都有对应的可读版本，重复播报只会打断导航。
 */
import { useMemo } from 'react';

import type { LetterStatus, LetterSummary } from '@chisu/shared-types';

import { useLetterList } from '../../features/letters/api';
import { formatDateTime } from '../../lib/format';
import styles from './DesktopStatus.module.css';

/** 在途判据：已寄出但尚未送达。与 `formatStatus` 里「在途中」的两态一致。 */
const IN_TRANSIT_STATUSES: readonly LetterStatus[] = ['SENT', 'IN_TRANSIT'];

/** 拉取条数：桌面只需要「最近一封」的 ETA，50 条足以覆盖一次投递窗口。 */
const STATUS_LIMIT = 50;

/** 字段缺失时的占位，不用 0 或空串代替，避免把「不知道」显示成「没有」。 */
const PLACEHOLDER = '—';

interface DesktopStatusProps {
  /** 登录态由 `useDesktopItems` 给出，访客态下整块不渲染。 */
  authenticated: boolean;
}

/** 在途条数：只数状态命中且未送达的项。 */
function countInTransit(items: readonly LetterSummary[]): number {
  return items.filter((item) => IN_TRANSIT_STATUSES.includes(item.status)).length;
}

/**
 * 最近一封的 ETA。
 *
 * 取最小值而不是列表首项：列表按创建时间倒序，最近写的那封不一定最早送达
 * （信封类型影响投递时长），用户关心的是「下一封什么时候到」。
 * 全部缺失时返回 null，由调用方渲染占位。
 */
function nearestEta(items: readonly LetterSummary[]): string | null {
  let best: string | null = null;
  let bestAt = Number.POSITIVE_INFINITY;
  for (const item of items) {
    if (item.etaAt === null || item.etaAt.length === 0) continue;
    const at = Date.parse(item.etaAt);
    if (!Number.isFinite(at)) continue;
    if (at >= bestAt) continue;
    bestAt = at;
    best = item.etaAt;
  }
  return best;
}

/** 连接状态：错误优先于加载，加载中不谎报「在线」。 */
function connectionLabel(isError: boolean, isLoading: boolean): string {
  if (isError) return '离线';
  if (isLoading) return '连接中';
  return '在线';
}

export function DesktopStatus({ authenticated }: DesktopStatusProps) {
  const query = useLetterList({ box: 'sent', limit: STATUS_LIMIT }, authenticated);

  const inTransit = useMemo<string>(() => {
    if (query.data === undefined) return PLACEHOLDER;
    return String(countInTransit(query.data.items));
  }, [query.data]);

  const eta = useMemo<string>(() => {
    if (query.data === undefined) return PLACEHOLDER;
    const nearest = nearestEta(query.data.items);
    if (nearest === null) return PLACEHOLDER;
    return formatDateTime(nearest);
  }, [query.data]);

  if (!authenticated) return null;

  const connection = connectionLabel(query.isError, query.isLoading);

  return (
    <aside className={styles.status} aria-hidden="true">
      <span className={styles.item}>
        在途 <span className={styles.value}>{inTransit}</span>
      </span>
      <span className={styles.divider} />
      <span className={styles.item}>
        预计 <span className={styles.value}>{eta}</span>
      </span>
      <span className={styles.divider} />
      <span className={styles.item}>
        <span
          className={query.isError ? styles.dotOffline : styles.dot}
          data-state={query.isError ? 'offline' : query.isLoading ? 'loading' : 'online'}
        />
        {connection}
      </span>
    </aside>
  );
}
