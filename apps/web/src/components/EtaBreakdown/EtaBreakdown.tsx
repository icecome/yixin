/**
 * EtaBreakdown：ETA 计算依据展示（F-05 要求"可解释"）。
 *
 * 明确写出「信封类型不参与投递时间距离计算」，
 * `formulaText` 直接来自服务端，前端不重算，避免两端漂移。
 */
import type { EtaBreakdownDto } from '@chisu/shared-types';

import styles from './EtaBreakdown.module.css';

export interface EtaBreakdownProps {
  breakdown: EtaBreakdownDto;
  /** 服务端额外给出的解释行（可选）。 */
  explainLines?: string[];
  /** 预计送达时间（ISO）。 */
  etaAt?: string | null;
  /** 已格式化的预计送达时间文案（可选，覆盖默认）。 */
  etaText?: string | null;
}

/**
 * 渲染 ETA 明细。
 * @param props 见 {@link EtaBreakdownProps}。
 */
export function EtaBreakdown({ breakdown, explainLines, etaAt, etaText }: EtaBreakdownProps) {
  const lines: string[] =
    explainLines !== undefined && explainLines.length > 0
      ? explainLines
      : buildFallbackExplainLines(breakdown);

  return (
    <section className={styles.card} aria-label="投递时间说明" data-testid="eta-breakdown">
      <header className={styles.header}>
        <h3 className={styles.title}>这封信大概什么时候到</h3>
        {etaText !== undefined && etaText !== null ? <p className={styles.eta}>{etaText}</p> : null}
      </header>

      <p className={styles.formula} data-testid="eta-formula">
        {breakdown.formulaText}
      </p>

      <dl className={styles.rows}>
        <div className={styles.row}>
          <dt>基础时间</dt>
          <dd>
            {breakdown.baseHours} 小时
            <span className={styles.reason}>（{breakdown.baseReason}）</span>
          </dd>
        </div>
        <div className={styles.row}>
          <dt>距离加成</dt>
          <dd>
            {breakdown.distanceHours} 小时
            <span className={styles.reason}>（{breakdown.distanceReason}）</span>
          </dd>
        </div>
        <div className={styles.rowTotal}>
          <dt>合计</dt>
          <dd>{breakdown.totalHours} 小时</dd>
        </div>
      </dl>

      <ul className={styles.lines}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <p className={styles.note}>
        信封样式只是心意，不参与投递时间的距离计算。
        {etaAt !== null && etaAt !== undefined ? `预计 ${formatEta(etaAt)} 抵达。` : ''}
      </p>
    </section>
  );
}

/** 服务端未提供 explainLines 时的兜底解释（仍是服务端公式的直译，不重算业务）。 */
function buildFallbackExplainLines(breakdown: EtaBreakdownDto): string[] {
  return [
    `基础 ${breakdown.baseHours} 小时 · ${breakdown.baseReason}`,
    `距离 ${breakdown.distanceHours} 小时 · ${breakdown.distanceReason}`,
    `合计 ${breakdown.totalHours} 小时`,
  ];
}

function formatEta(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '稍后';
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  const hour = `${date.getHours()}`.padStart(2, '0');
  const minute = `${date.getMinutes()}`.padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}
