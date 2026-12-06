/**
 * ETA 计算（前后端共用纯函数，零运行时依赖）。
 *
 * 规则要点：
 * - 信封类型**完全不参与**（函数签名不含 envelopeType，从类型层面杜绝）；
 * - `hourScale` 只影响物理时间（etaAt），**不影响** formulaText 文案；
 * - 系统笔友固定 `systemEtaSeconds`，距离不参与。
 */

export const ETA_RULE_VERSION = 'eta-v1';

export const RELATION_STAGE_BASE_HOURS = {
  ACQUAINTED: 24,
  FAMILIAR: 12,
  // CLOSE 预留（V1.1 4h），V1.0 不开放
} as const;

export const DISTANCE_HOURS = {
  SAME_CITY: 0,
  CROSS_PROVINCE: 6,
  CROSS_COUNTRY: 12,
  UNKNOWN: 6,
} as const;

export type DistanceKind = keyof typeof DISTANCE_HOURS;
export type RelationStage = keyof typeof RELATION_STAGE_BASE_HOURS;

export const RELATION_STAGE_LABELS: Record<RelationStage, string> = {
  ACQUAINTED: '初识',
  FAMILIAR: '熟悉',
};

export const DISTANCE_LABELS: Record<DistanceKind, string> = {
  SAME_CITY: '同城',
  CROSS_PROVINCE: '跨省',
  CROSS_COUNTRY: '跨国',
  UNKNOWN: '距离未知',
};

export const DEFAULT_SYSTEM_ETA_SECONDS = 180;

export interface EtaPlace {
  city?: string | null;
  country?: string | null;
}

export interface EtaInput {
  stage: RelationStage;
  senderCity?: string | null;
  senderCountry?: string | null;
  recipientCity?: string | null;
  recipientCountry?: string | null;
  isSystemRecipient: boolean;
  now: Date;
  /** 测试压缩：把「小时」按比例压为秒。生产为 undefined/1 */
  hourScale?: number;
  /** 系统笔友固定 ETA 秒数（覆盖 stage/distance） */
  systemEtaSeconds?: number;
}

export interface EtaResult {
  etaAt: string; // ISO 8601 UTC
  baseHours: number;
  baseReason: string; // '初识' | '熟悉' | '通信练习'
  distanceHours: number;
  distanceReason: string; // '同城' | '跨省' | '跨国' | '距离未知'
  totalHours: number;
  totalSeconds: number; // 压缩后真实秒数
  formulaText: string; // '初识 24h + 跨省 6h = 30h' | '通信练习 · 约 3 分钟'
  ruleVersion: string;
  envelopeExcluded: true; // 恒为 true，明确信封不参与
  explainLines: string[];
}

const MS_PER_SECOND = 1000;

function trimOrNull(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length > 0 ? t : null;
}

/**
 * 距离分类：跨国 > 同城 / 跨省 > 未知。
 */
export function classifyDistance(a: EtaPlace, b: EtaPlace): DistanceKind {
  const aCity = trimOrNull(a.city);
  const aCountry = trimOrNull(a.country);
  const bCity = trimOrNull(b.city);
  const bCountry = trimOrNull(b.country);
  if (!aCity || !aCountry || !bCity || !bCountry) return 'UNKNOWN';
  if (aCountry !== bCountry) return 'CROSS_COUNTRY';
  if (aCity === bCity) return 'SAME_CITY';
  return 'CROSS_PROVINCE';
}

/** 把秒数格式化为「X 分钟」/「X 小时」便于系统笔友文案。 */
function humanizeSeconds(seconds: number): string {
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`;
  return `${seconds} 秒`;
}

/**
 * 计算 ETA 结果。
 */
export function computeEta(input: EtaInput): EtaResult {
  const scale = input.hourScale && input.hourScale > 0 ? input.hourScale : 1;
  const nowMs = input.now.getTime();

  // ── 系统笔友分支：固定秒数，距离不参与 ──
  if (input.isSystemRecipient) {
    const seconds =
      typeof input.systemEtaSeconds === 'number' && input.systemEtaSeconds > 0
        ? input.systemEtaSeconds
        : DEFAULT_SYSTEM_ETA_SECONDS;
    const etaAt = new Date(nowMs + seconds * MS_PER_SECOND).toISOString();
    return {
      etaAt,
      baseHours: 0,
      baseReason: '通信练习',
      distanceHours: 0,
      distanceReason: '不参与',
      totalHours: 0,
      totalSeconds: seconds,
      formulaText: `通信练习 · 约 ${humanizeSeconds(seconds)}`,
      ruleVersion: ETA_RULE_VERSION,
      envelopeExcluded: true,
      explainLines: [
        '系统笔友信件为通信练习，固定送达时长',
        `固定时长：${humanizeSeconds(seconds)}`,
        '信封类型仅表达心意，不影响送达时间',
      ],
    };
  }

  // ── 真实笔友分支：基础时长 + 距离 ──
  const stage: RelationStage = input.stage in RELATION_STAGE_BASE_HOURS ? input.stage : 'ACQUAINTED';
  const baseHours = RELATION_STAGE_BASE_HOURS[stage];
  const baseReason = RELATION_STAGE_LABELS[stage];
  const distanceKind = classifyDistance(
    { city: input.senderCity, country: input.senderCountry },
    { city: input.recipientCity, country: input.recipientCountry },
  );
  const distanceHours = DISTANCE_HOURS[distanceKind];
  const distanceReason = DISTANCE_LABELS[distanceKind];
  const totalHours = baseHours + distanceHours;
  const totalSeconds = Math.round((totalHours * 3600) / scale);
  const etaAt = new Date(nowMs + totalSeconds * MS_PER_SECOND).toISOString();

  const formulaText = `${baseReason} ${baseHours}h + ${distanceReason} ${distanceHours}h = ${totalHours}h`;

  const senderLabel = trimOrNull(input.senderCity) ?? '寄信地未知';
  const recipientLabel = trimOrNull(input.recipientCity) ?? '收信地未知';
  const distanceSuffix = distanceKind === 'UNKNOWN' ? '，距离未知，按跨省计' : '';

  const explainLines = [
    `关系阶段：${baseReason}（基础 ${baseHours}h）`,
    `距离：${senderLabel} → ${recipientLabel}，${distanceReason}（+${distanceHours}h）${distanceSuffix}`,
    '信封类型仅表达心意，不影响送达时间',
  ];

  return {
    etaAt,
    baseHours,
    baseReason,
    distanceHours,
    distanceReason,
    totalHours,
    totalSeconds,
    formulaText,
    ruleVersion: ETA_RULE_VERSION,
    envelopeExcluded: true,
    explainLines,
  };
}
