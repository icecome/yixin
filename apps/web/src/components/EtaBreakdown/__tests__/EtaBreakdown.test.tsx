/**
 * EtaBreakdown 单测：F-05「显示计算依据」「信封不参与」。
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { EtaBreakdownDto } from '@chisu/shared-types';

import { EtaBreakdown } from '../EtaBreakdown';

const BREAKDOWN: EtaBreakdownDto = {
  baseHours: 24,
  baseReason: '初识',
  distanceHours: 6,
  distanceReason: '跨省',
  totalHours: 30,
  formulaText: '初识 24h + 跨省 6h = 30h',
  ruleVersion: 'eta-v1',
  envelopeExcluded: true,
};

describe('EtaBreakdown', () => {
  it('原样展示服务端 formulaText，不重算', () => {
    render(<EtaBreakdown breakdown={BREAKDOWN} />);
    expect(screen.getByTestId('eta-formula').textContent).toBe('初识 24h + 跨省 6h = 30h');
  });

  it('展示基础/距离/合计三项拆解', () => {
    render(<EtaBreakdown breakdown={BREAKDOWN} />);
    const rows = screen.getByLabelText('投递时间说明');
    expect(rows.textContent).toContain('24 小时');
    expect(rows.textContent).toContain('初识');
    expect(rows.textContent).toContain('6 小时');
    expect(rows.textContent).toContain('跨省');
    expect(rows.textContent).toContain('30 小时');
  });

  it('明确提示信封不参与投递时间', () => {
    render(<EtaBreakdown breakdown={BREAKDOWN} />);
    expect(screen.getByText(/信封样式只是心意，不参与投递时间的距离计算/)).toBeTruthy();
  });

  it('优先使用服务端 explainLines', () => {
    render(<EtaBreakdown breakdown={BREAKDOWN} explainLines={['自定义解释一']} />);
    expect(screen.getByText('自定义解释一')).toBeTruthy();
  });
});
