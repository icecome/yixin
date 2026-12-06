/**
 * ETA 单测：信封不参与 / 距离三档 / 系统笔友 / 压缩 / 文案不变。
 */
import { describe, expect, it } from 'vitest';
import { classifyDistance, computeEta, ETA_RULE_VERSION } from '@chisu/shared-types';

const NOW = new Date('2026-12-04T09:00:00.000Z');

function base(overrides: Partial<Parameters<typeof computeEta>[0]> = {}): ReturnType<typeof computeEta> {
  return computeEta({
    stage: 'ACQUAINTED',
    senderCity: '上海',
    senderCountry: 'CN',
    recipientCity: '成都',
    recipientCountry: 'CN',
    isSystemRecipient: false,
    now: NOW,
    ...overrides,
  });
}

describe('computeEta · 基础规则', () => {
  it('ACQUAINTED + 跨省：24h + 6h = 30h，formulaText 精确', () => {
    const r = base();
    expect(r.baseHours).toBe(24);
    expect(r.baseReason).toBe('初识');
    expect(r.distanceHours).toBe(6);
    expect(r.distanceReason).toBe('跨省');
    expect(r.totalHours).toBe(30);
    expect(r.formulaText).toBe('初识 24h + 跨省 6h = 30h');
    expect(r.ruleVersion).toBe(ETA_RULE_VERSION);
    expect(r.envelopeExcluded).toBe(true);
    expect(r.etaAt).toBe('2026-12-05T15:00:00.000Z'); // now + 30h
    expect(r.explainLines).toHaveLength(3);
    expect(r.explainLines[1]).toContain('上海 → 成都');
  });

  it('FAMILIAR（熟悉）：12h 基础', () => {
    const r = base({ stage: 'FAMILIAR' });
    expect(r.baseHours).toBe(12);
    expect(r.baseReason).toBe('熟悉');
    expect(r.totalHours).toBe(18);
    expect(r.formulaText).toBe('熟悉 12h + 跨省 6h = 18h');
  });

  it('信封类型不参与：computeEta 签名不含 envelopeType，相同输入结果恒等', () => {
    // 类型层面：构造时多传 envelopeType 也不影响（运行期被忽略）
    const a = base();
    const b = base();
    expect(a).toEqual(b);
    expect(Object.keys(base())).not.toContain('envelopeType');
  });

  it('压缩：hourScale=3600 → 30h 压为 30s，但 formulaText 不变', () => {
    const r = base({ hourScale: 3600 });
    expect(r.totalHours).toBe(30);
    expect(r.totalSeconds).toBe(30);
    expect(r.etaAt).toBe('2026-12-04T09:00:30.000Z');
    expect(r.formulaText).toBe('初识 24h + 跨省 6h = 30h');
  });

  it('压缩：hourScale=86400 → 30h 压为 1s（向上取整）', () => {
    const r = base({ hourScale: 86400 });
    expect(r.totalSeconds).toBe(1);
  });

  it('系统笔友：固定秒数，距离不参与', () => {
    const r = base({
      isSystemRecipient: true,
      recipientCity: 'Tokyo',
      recipientCountry: 'JP',
      systemEtaSeconds: 180,
    });
    expect(r.baseReason).toBe('通信练习');
    expect(r.totalSeconds).toBe(180);
    expect(r.formulaText).toBe('通信练习 · 约 3 分钟');
    expect(r.etaAt).toBe('2026-12-04T09:03:00.000Z');
    expect(r.distanceHours).toBe(0);
  });

  it('系统笔友默认 180s（未传 systemEtaSeconds）', () => {
    const r = base({ isSystemRecipient: true });
    expect(r.totalSeconds).toBe(180);
  });
});

describe('classifyDistance · 三档 + 未知', () => {
  it('同城', () => {
    expect(classifyDistance({ city: '上海', country: 'CN' }, { city: '上海', country: 'CN' })).toBe('SAME_CITY');
  });
  it('跨省（同国不同城）', () => {
    expect(classifyDistance({ city: '上海', country: 'CN' }, { city: '成都', country: 'CN' })).toBe('CROSS_PROVINCE');
  });
  it('跨国（国家不同）', () => {
    expect(classifyDistance({ city: '上海', country: 'CN' }, { city: 'Tokyo', country: 'JP' })).toBe('CROSS_COUNTRY');
  });
  it('距离未知（任一方缺 city/country）', () => {
    expect(classifyDistance({ city: null, country: 'CN' }, { city: '成都', country: 'CN' })).toBe('UNKNOWN');
    expect(classifyDistance({ city: '上海', country: null }, { city: '成都', country: 'CN' })).toBe('UNKNOWN');
  });

  it('距离三档小时数：同城 0 / 跨省 6 / 跨国 12', () => {
    expect(base({ recipientCity: '上海' }).distanceHours).toBe(0);
    expect(base({ recipientCity: '成都', recipientCountry: 'CN' }).distanceHours).toBe(6);
    expect(base({ recipientCity: 'Tokyo', recipientCountry: 'JP' }).distanceHours).toBe(12);
  });

  it('距离未知取 6h 且 explainLines 标注', () => {
    const r = base({ senderCity: null });
    expect(r.distanceHours).toBe(6);
    expect(r.distanceReason).toBe('距离未知');
    expect(r.explainLines[1]).toContain('距离未知，按跨省计');
  });
});
