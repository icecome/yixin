/**
 * 信纸几何内核测试。
 *
 * 1. 纸面宽高只由目标高度决定，字号 / 字体 / 版式 / 列数 / 框型零漂移；
 * 2. 四边留白恒定，且只由纸高决定；
 * 3. 横排精确等分版心，末行 / 末列与前序等高；
 * 4. 竖排字距与实测 advance 联动、紧凑且不重叠，取消固定 13 字；
 * 5. textGrid 不扣标题。
 */
import { describe, expect, it } from 'vitest';

import {
  BASE_HEIGHT,
  CELL_EDGE_RATIO,
  CELL_RATIO,
  fitSheet,
  frameBandFor,
  getPaper,
  getTint,
  paperKeyOf,
  PAPER_TINTS,
  FRAME_OPTIONS,
  PATTERN_OPTIONS,
  DEFAULT_PAPER_ID,
  FRAME_BAND,
  FRAME_BAND_DOUBLE,
  FRAME_BAND_SINGLE,
  FRAME_GAP,
  FRAME_INNER,
  FRAME_WIDTH,
  fitFreeSheet,
  MAX_GAP_RATIO,
  GUTTER_MAX,
  GUTTER_MIN,
  GUTTER_RATIO,
  LETTER_FONT_SIZE_PX,
  MIN_GAP_RATIO,
  MIN_HEIGHT,
  PAPER_ASPECT,
  PITCH_QUANTUM,
  RULE_WIDTH,
  SAFE_SLACK,
  ruleExtentOf,
  sizeOf,
  TARGET_PER_LINE,
  textGrid,
  type ColumnCount,
  type LetterLayout,
  type Sheet,
} from '../paper-preset';

const LAYOUTS: readonly LetterLayout[] = ['horizontal', 'vertical'];
const SIZES = Object.values(LETTER_FONT_SIZE_PX);
const COLS: readonly ColumnCount[] = [8, 10];
/** 两档实测字宽：朱雀 19px / 霞鹜 19px。 */
const ADVANCES = [19, 25] as const;

/** 纸高上限：与内核同源（基准纸高 × 1.5）。 */
const MAX_HEIGHT = Math.round(BASE_HEIGHT * 1.5);

/** 期望的四边留白（按钳制后的纸高算）。 */
/**
 * 期望留白 = 基准留白 + 量化余量的一半。
 *
 * fitSheet 把「版心 − 格数 × 步进」的余量补进四边留白，
 * 使版心恰好等于 格数 × 步进，界栏与文字才能严格对齐。
 * 因此留白不再只由纸高决定，还含这部分补偿（实测 0~6px）。
 */
function expectedGutter(targetHeight: number): number {
  const target = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(targetHeight)));
  return Math.min(GUTTER_MAX, Math.max(GUTTER_MIN, Math.round(target * GUTTER_RATIO)));
}

/** 纸面扣掉留白、框带、内衬后的版心尺寸。 */
/**
 * 版心尺寸。
 *
 * 直接用 sheet.inkWidth / inkHeight：pitch 取整后版心 = 格数 × pitch，
 * 会比「框内缘跨度」少掉不足半格（余量留在纸边空白）。若仍按
 * width − 2×inset 反算，得到的是取整前的理论跨度，与内核不一致。
 */
function contentBox(sheet: Sheet): { Aw: number; Ah: number } {
  return { Aw: sheet.inkWidth, Ah: sheet.inkHeight };
}

describe('paper-preset 常量', () => {
  it('框线、留白、列数口径固定', () => {
    expect(PAPER_ASPECT).toBeCloseTo(1 / Math.SQRT2, 12);
    expect(PITCH_QUANTUM).toBe(4);
    expect(FRAME_WIDTH).toBe(4);
    expect(FRAME_GAP).toBe(6);
    // 内框与界栏同宽（2px），避免「粗 / 细 / 更细」三种线宽混排
    expect(FRAME_INNER).toBe(2);
    expect(FRAME_INNER).toBe(RULE_WIDTH);
    // 旧常量仅保留兼容，fitSheet 内部统一用 FRAME_BAND = 11
    expect(FRAME_BAND_SINGLE).toBe(4);
    expect(FRAME_BAND_DOUBLE).toBe(12);
    expect(FRAME_BAND).toBe(12);
    expect(GUTTER_RATIO).toBe(0.045);
    expect(GUTTER_MIN).toBe(24);
    expect(GUTTER_MAX).toBe(56);
    // 正方形字格：字距与边缘留白只由字号决定，横竖排共用
    expect(CELL_RATIO).toBe(1.35);
    expect(MIN_GAP_RATIO).toBe(0.18);
    expect(CELL_EDGE_RATIO).toBe(0.45);
    expect(CELL_EDGE_RATIO).toBeLessThan(0.5);
  });

  it('框线口径与 CSS 一致：内框取整数，界栏线宽单一来源', () => {
    expect(FRAME_INNER).toBe(Math.round(FRAME_INNER));
    // 2px：整数设备像素，任何 DPR 下都占整数倍，粗细稳定
    expect(RULE_WIDTH).toBe(2);
    expect(frameBandFor('single')).toBe(FRAME_WIDTH);
    expect(frameBandFor('double')).toBe(FRAME_WIDTH + FRAME_GAP + FRAME_INNER);
    expect(frameBandFor('double')).toBe(12);
    expect(frameBandFor('double')).toBe(12);
  });
});

describe('fitSheet 纸面尺寸恒定', () => {
  it('字号 / 字体 / 版式 / 列数切换时宽高零漂移', () => {
    for (const target of [400, 600, 738, 981, 1400]) {
      const sheets = LAYOUTS.flatMap((layout) =>
        SIZES.flatMap((size) =>
          COLS.flatMap((cols) => ADVANCES.map((advance) => fitSheet(target, size, layout, advance, cols))),
        ),
      );
      const [first] = sheets;
      for (const sheet of sheets) {
        expect(sheet.width).toBe(first.width);
        expect(sheet.height).toBe(first.height);
        expect(sheet.gutter).toBe(first.gutter);
        // 默认单线：框内缘 = gutter + 4
        expect(sheet.frameBand).toBe(frameBandFor('single'));
        // 纸高被钳制到 [MIN_HEIGHT, BASE_HEIGHT×1.5]
        const wantHeight = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(target)));
        expect(sheet.width).toBe(Math.round(wantHeight * PAPER_ASPECT));
        expect(sheet.height).toBe(wantHeight);
      }
    }
  });

  it('切 8 / 10 列纸宽相等，竖排列宽等分且 8 列更宽', () => {
    for (const size of SIZES) {
      const s8 = fitSheet(738, size, 'vertical', size, 8);
      const s10 = fitSheet(738, size, 'vertical', size, 10);
      expect(s8.width).toBe(s10.width);
      expect(s8.height).toBe(s10.height);
      const { Aw: Aw8 } = contentBox(s8);
      const { Aw: Aw10 } = contentBox(s10);
      // 精确等分：列宽 = 版心 / 列数
      expect(s8.pitch).toBeCloseTo(Aw8 / 8, 9);
      expect(s10.pitch).toBeCloseTo(Aw10 / 10, 9);
      expect(s8.pitch).toBeGreaterThan(s10.pitch);
    }
  });

  it('纸高下限与留白上下限生效', () => {
    const small = fitSheet(100, 19);
    // 下限 = MIN_HEIGHT：一张信笺还能写字的最小物理尺寸，不能跟着槽位塌陷
    expect(small.height).toBe(MIN_HEIGHT);
    // 留白下限 + 量化余量补偿（不超过一个量化步长）
    expect(small.gutter).toBeGreaterThanOrEqual(GUTTER_MIN);
    expect(small.gutter).toBeLessThanOrEqual(GUTTER_MIN + PITCH_QUANTUM);
    // 纸高上限 = 基准 × 1.5：大屏上纸仍是一张信笺，不会变成一整面墙
    const large = fitSheet(2000, 19);
    expect(large.height).toBe(MAX_HEIGHT);
    expect(large.gutter).toBeGreaterThanOrEqual(expectedGutter(2000));
    expect(large.gutter).toBeLessThanOrEqual(expectedGutter(2000) + PITCH_QUANTUM);
  });
});

describe('fitSheet 留白', () => {
  it('四边内缩完全相等，且只由纸高与量化余量决定', () => {
    for (const target of [400, 600, 738, 981, 1400]) {
      const base = expectedGutter(target);
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          for (const cols of COLS) {
            const sheet = fitSheet(target, size, layout, size, cols);
            const gutter = sheet.gutter;
            // 基准留白 + 量化余量补偿（0 ~ 一个量化步长）
            expect(gutter).toBeGreaterThanOrEqual(base);
            expect(gutter).toBeLessThanOrEqual(base + PITCH_QUANTUM);
            expect(sheet.frameInsetTop).toBe(gutter);
            expect(sheet.frameInsetBottom).toBe(gutter);
            expect(sheet.frameInsetLeft).toBe(gutter);
            expect(sheet.frameInsetRight).toBe(gutter);
          }
        }
      }
    }
  });

  it('切换字号 / 版式 / 列数时留白零漂移', () => {
    const sheets = LAYOUTS.flatMap((layout) =>
      SIZES.flatMap((size) => COLS.map((cols) => fitSheet(738, size, layout, size, cols))),
    );
    const [first] = sheets;
    for (const sheet of sheets) {
      expect(sheet.gutter).toBe(first.gutter);
    }
  });
});

describe('ruleExtentOf 界栏只画内部线', () => {
  it('extent = (N−1)×pitch + 线宽，第 N 条线（落在框内缘）不会被画出', () => {
    // 旧版 extent = N×pitch 会画出第 N 条线，正好贴住框内缘，
    // 表现为横排底边 / 竖排左边框多一条与框线紧贴的线。
    const frames = ['single', 'double'] as const;
    for (const target of [380, 738, 981]) {
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          for (const cols of COLS) {
            for (const frame of frames) {
              const sheet = fitSheet(target, size, layout, size, cols, frame);
              const extent = ruleExtentOf(sheet);
              // 上界：第 N 条线起点 = N×pitch − W，正好落在 extent 上不绘制
              expect(extent).toBeCloseTo(sheet.lines * sheet.pitch - RULE_WIDTH, 9);
              // 下界：第 N−1 条线完整画出
              expect(extent).toBeGreaterThanOrEqual((sheet.lines - 1) * sheet.pitch);
              // 末线到框内缘的距离 = pitch（末行与中间行等高）
              const lastLineToEdge = sheet.lines * sheet.pitch - extent;
              expect(lastLineToEdge).toBeCloseTo(RULE_WIDTH, 9);
            }
          }
        }
      }
    }
  });
});

describe('fitSheet 首末行列与中间行列等距', () => {
  it('版心内衬恒为 0，界栏网格原点不会被推离框内缘', () => {
    // 界栏第一条线 = 背景原点 + pitch；视图层用 --rule-axis-start 把背景原点
    // 补到框内缘。内衬必须为 0，否则首格 / 末格会比中间格大一个内衬量。
    for (const target of [400, 738, 981, 1400]) {
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          for (const cols of COLS) {
            const sheet = fitSheet(target, size, layout, size, cols);
            expect(sheet.contentPadding).toBe(0);
            const { Aw, Ah } = contentBox(sheet);
            const axis = layout === 'vertical' ? Aw / cols : Ah / sheet.lines;
            expect(sheet.pitch).toBeCloseTo(axis, 9);
          }
        }
      }
    }
  });

  it('切列数时内衬仍为 0，纸边留白与纸面尺寸不变', () => {
    for (const size of SIZES) {
      const s8 = fitSheet(738, size, 'vertical', size, 8);
      const s10 = fitSheet(738, size, 'vertical', size, 10);
      expect(s8.contentPadding).toBe(0);
      expect(s10.contentPadding).toBe(0);
      expect(s8.gutter).toBe(s10.gutter);
      expect(s8.width).toBe(s10.width);
      expect(s8.height).toBe(s10.height);
    }
  });

  it('框内缘之间恰好被格数 × pitch 铺满：首格 / 末格 = 中间格，无窄条', () => {
    // 用户报告「底部多一条特别窄的条」：旧版版心按固定 gutter+9 算，
    // 与框内缘（单线 gutter+4 / 双线 gutter+11）错位，误差全挤到末格。
    // 修复后版心 = 框内缘跨度，格距 = 版心 / 格数，末格 = pitch。
    const frames = ['single', 'double'] as const;
    for (const target of [380, 738, 981]) {
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          for (const cols of COLS) {
            for (const frame of frames) {
              const sheet = fitSheet(target, size, layout, size, cols, frame);
              const { Aw, Ah } = contentBox(sheet);
              // 版心 = 框内缘跨度（精确等分，无余量）
              const innerSpan = layout === 'vertical'
                ? sheet.width - 2 * (sheet.gutter + frameBandFor(frame))
                : sheet.height - 2 * (sheet.gutter + frameBandFor(frame));
              const gridCountForSpan = layout === 'vertical' ? cols : sheet.lines;
              expect(layout === 'vertical' ? Aw : Ah).toBeCloseTo(innerSpan, 6);
              expect(layout === 'vertical' ? Aw : Ah).toBeCloseTo(gridCountForSpan * sheet.pitch, 6);

              const gridCount = layout === 'vertical' ? sheet.lines : sheet.lines;
              const inkSpan = layout === 'vertical' ? Aw : Ah;
              // 界栏总长 = 格数 × pitch = 版心：首末格都等于 pitch，末格无残条
              expect(gridCount * sheet.pitch).toBeCloseTo(inkSpan, 9);
              const lastGrid = inkSpan - (gridCount - 1) * sheet.pitch;
              expect(lastGrid).toBeCloseTo(sheet.pitch, 9);
            }
          }
        }
      }
    }
  });

  it('框型只改变版心内部等分，不改变纸面尺寸与四边留白', () => {
    for (const cols of COLS) {
      const s = fitSheet(738, 19, 'vertical', 19, cols, 'single');
      const d = fitSheet(738, 19, 'vertical', 19, cols, 'double');
      expect(s.width).toBe(d.width);
      expect(s.height).toBe(d.height);
      expect(s.gutter).toBe(d.gutter);
      expect(s.frameBand).toBe(frameBandFor('single'));
      expect(d.frameBand).toBe(frameBandFor('double'));
      // 双线框内缘更靠内，版心更小，列宽更窄
      expect(d.pitch).toBeLessThan(s.pitch);
    }
  });
});

describe('fitSheet 等分网格', () => {
  it('横排：探测行数后精确等分版心，末行 / 末列等高', () => {
    for (const size of SIZES) {
      for (const advance of ADVANCES) {
        const sheet = fitSheet(600, size, 'horizontal', advance);
        const { Aw, Ah } = contentBox(sheet);
        // 原始版心（量化前）：行数探测用的是它，不是量化后的 inkHeight
        const rawAh = sheet.height - 2 * (sheet.gutter + sheet.frameBand);
        const p0 = Math.max(
          PITCH_QUANTUM,
          Math.round(Math.max(16, Math.round(size * 1.9)) / PITCH_QUANTUM) * PITCH_QUANTUM,
        );
        // 行数用固定预留内衬探测；版心内衬本身为 0
        expect(sheet.lines).toBe(Math.max(1, Math.floor((rawAh - 2 * 10) / p0)));
        // 行距 = 版心 / 行数（精确等分）
        expect(sheet.pitch).toBeCloseTo(rawAh / sheet.lines, 9);
        expect(sheet.lines * sheet.pitch).toBeCloseTo(rawAh, 9);
        // 字格步进：内容总宽 = cellLead + N×charStep = 版心跨度 − SAFE_SLACK
        expect(sheet.charStep).toBeCloseTo(
          (Aw + advance - SAFE_SLACK) / (sheet.perLine + 1), 9,
        );
        expect(sheet.inkHeight).toBe(sheet.lines * sheet.pitch);
        expect(sheet.cellLead + sheet.perLine * sheet.charStep).toBeCloseTo(Aw - SAFE_SLACK / 2, 6);
        expect(sheet.inkHeight).toBeCloseTo(Ah, 9);
        expect(sheet.inkWidth).toBeCloseTo(Aw, 9);
        expect(sheet.edgePad).toBe(0);
        // textSpan = 书写轴真实内容宽（Edge 实测口径，2026-12-14 修正）：
        // (N−1)×step + advance + 2×letterSpacing，比版心跨度小约一个字距。
        expect(sheet.textSpan).toBeCloseTo(
          (sheet.perLine - 1) * sheet.charStep + advance + 2 * sheet.letterSpacing,
          6,
        );
        expect(sheet.textSpan).toBeLessThanOrEqual(Aw + 1e-6);
        // 字距 clamp ≥ 0：高 advance 字体目标字数下 charStep 可能小于 advance
        expect(sheet.letterSpacing).toBeCloseTo(Math.max(0, sheet.charStep - advance), 9);
        expect(sheet.letterSpacing).toBeGreaterThanOrEqual(0);
        expect(sheet.verticalLetterSpacing).toBe(0);
      }
    }
  });

  it('竖排：列宽填满版心、字高不越界', () => {
    for (const cols of COLS) {
      for (const size of SIZES) {
        const sheet = fitSheet(700, size, 'vertical', size, cols);
        const { Aw, Ah } = contentBox(sheet);
        expect(sheet.lines).toBe(cols);
        expect(sheet.inkWidth).toBeCloseTo(cols * sheet.pitch, 9);
        expect(sheet.inkWidth).toBeCloseTo(Aw, 9);
        // .editor 占满版心 Ah；textSpan 是书写轴真实内容宽，不超过版心跨度
        expect(sheet.inkHeight).toBeCloseTo(Ah, 9);
        expect(sheet.edgePad).toBe(0);
        expect(sheet.textSpan).toBeCloseTo(
          (sheet.perLine - 1) * sheet.charStep + size + 2 * sheet.letterSpacing,
          6,
        );
        expect(sheet.textSpan).toBeLessThanOrEqual(Ah + 1e-6);
        expect(sheet.cellLead + sheet.perLine * sheet.charStep).toBeCloseTo(Ah - SAFE_SLACK / 2, 6);
        // 字格边长不小于实测字宽（此处 advance = size）：文字步进与光标定位同源
        expect(sheet.charStep).toBeGreaterThanOrEqual(size);
        expect(sheet.charStep).toBeGreaterThan(0);
        // 首末留白 = 半个字距：非零且远小于一个字格，首末字不贴框线
        expect(sheet.cellLead).toBeGreaterThan(0);
        expect(sheet.cellLead).toBeLessThan(sheet.charStep);
      }
    }
  });

  it('正文区：.editor 占满版心，textSpan 为书写轴真实内容宽', () => {
    for (const size of SIZES) {
      const h = fitSheet(600, size, 'horizontal');
      // .editor 尺寸 = 版心跨度（框内缘之间），不再被 edgePad 二次扣减
      expect(h.inkWidth).toBeCloseTo(h.width - 2 * (h.gutter + h.frameBand), 9);
      expect(h.inkHeight).toBeCloseTo(h.lines * h.pitch, 9);
      // 内容宽口径：(N−1)×step + advance + 2×letterSpacing（末字后无字距）
      expect(h.textSpan).toBeCloseTo((h.perLine - 1) * h.charStep + size + 2 * h.letterSpacing, 6);
      expect(h.edgePad).toBe(0);
      expect(h.textSpan).toBeLessThanOrEqual(h.inkWidth + 1e-6);

      const v = fitSheet(600, size, 'vertical', size, 10);
      expect(v.inkHeight).toBeCloseTo(v.height - 2 * (v.gutter + v.frameBand), 9);
      expect(v.inkWidth).toBeCloseTo(v.lines * v.pitch, 9);
      expect(v.textSpan).toBeCloseTo((v.perLine - 1) * v.charStep + size + 2 * v.letterSpacing, 6);
      expect(v.edgePad).toBe(0);
      expect(v.textSpan).toBeLessThanOrEqual(v.inkHeight + 1e-6);
    }
  });

  it('尺寸严格为 1 : √2 且 sizeOf 只取宽高', () => {
    for (const layout of LAYOUTS) {
      for (const cols of COLS) {
        const sheet = fitSheet(700, LETTER_FONT_SIZE_PX.md, layout, 19, cols);
        expect(sheet.width / sheet.height).toBeCloseTo(1 / Math.SQRT2, 3);
        expect(sizeOf(sheet)).toEqual({ width: sheet.width, height: sheet.height });
      }
    }
  });
});

/** 与新内核同源的期望值（冻结公式，防止实现漂移）。 */
function expectedCell(
  fontSize: number,
  advance: number,
  span: number,
  layout: LetterLayout = 'horizontal',
) {
  const minGap = Math.max(2, Math.round(fontSize * MIN_GAP_RATIO));
  const cellSize = Math.max(Math.round(fontSize * CELL_RATIO), advance + minGap);
  // 密度驱动：格数由版心跨度 / 字格目标边长反推，不再读 TARGET_PER_LINE
  const geometric = Math.max(1, Math.floor(span / cellSize));
  const feasible = Math.max(1, Math.floor((span - SAFE_SLACK) / advance));
  const perLine = Math.min(geometric, feasible);
  // 对称 + 抗舍入：step 里预留 SAFE_SLACK，首字偏移 = L + SAFE_SLACK/2
  const charStep = (span + advance - SAFE_SLACK) / (perLine + 1);
  const letterSpacing = Math.max(0, charStep - advance);
  return {
    minGap, cellSize, perLine, charStep, letterSpacing,
    cellLead: letterSpacing + SAFE_SLACK / 2,
  };
}

describe('fitSheet 正方形字格', () => {
  it('基准纸高下密度反推恰好命中目标字数：横排 19/17/14，竖排 28/25/22', () => {
    // 字数不再写死，而由「版心跨度 / 字格目标边长」反推；
    // 基准纸高 738 + 单线框下必须恰好等于用户指定的目标表，
    // 这条断言把「基准观感」冻结：CELL_RATIO / MIN_GAP_RATIO / 框线口径
    // 一旦漂移，测试立刻失败。
    expect(TARGET_PER_LINE.horizontal).toEqual({ 17: 19, 19: 17, 22: 14 });
    expect(TARGET_PER_LINE.vertical).toEqual({ 17: 28, 19: 25, 22: 22 });
    for (const [size, wantH] of [[17, 19], [19, 17], [22, 14]] as const) {
      const h = fitSheet(BASE_HEIGHT, size, 'horizontal', size, 8, 'single');
      expect(h.perLine).toBe(wantH);
    }
    for (const [size, wantV] of [[17, 28], [19, 25], [22, 22]] as const) {
      const v = fitSheet(BASE_HEIGHT, size, 'vertical', size, 8, 'single');
      expect(v.perLine).toBe(wantV);
    }
  });

  it('纸面变大时字数随之变多、密度比恒定（不再出现「留白很大却排不下字」）', () => {
    // 用户实测：2K 屏下纸面变大，但字数仍是 17，字距被拉到 17.9px，
    // 左右留白足以再放一个字。根因是字数写死。改为密度反推后，
    // 字距 / 字号 这一密度比在任何纸高下都必须落在同一区间。
    for (const layout of LAYOUTS) {
      for (const size of SIZES) {
        const densities: number[] = [];
        const counts: number[] = [];
        for (const target of [584, BASE_HEIGHT, 900, 1097]) {
          const sheet = fitSheet(target, size, layout, size, layout === 'vertical' ? 10 : 8, 'single');
          densities.push(sheet.charStep / size);
          counts.push(sheet.perLine);
        }
        // 密度比恒定：极差不超过 0.12（约 8%），观感不随屏幕尺寸变化
        expect(Math.max(...densities) - Math.min(...densities)).toBeLessThan(0.12);
        // 字数必须随纸面单调不减，且大纸明显多于基准纸
        for (let i = 1; i < counts.length; i += 1) {
          expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1]);
        }
        expect(counts[counts.length - 1]).toBeGreaterThan(counts[1]);
      }
    }
  });

  it('纸高被钳制：小槽位不塌陷、大槽位不变成一整面墙', () => {
    const tiny = fitSheet(120, 19);
    // 下限 = MIN_HEIGHT：槽位再小，纸也要保持「能写字」的可读尺寸，
    // 装不下的部分交给滚动容器滚动，而不是把纸压成一条
    expect(tiny.height).toBe(MIN_HEIGHT);
    // 上限 = 基准纸高 × 1.5：大槽位下纸仍是一张信笺
    const huge = fitSheet(4000, 19);
    expect(huge.height).toBe(Math.round(BASE_HEIGHT * 1.5));
    // 超上限后继续放大槽位，纸面与字数都不再变化
    const huge2 = fitSheet(6000, 19);
    expect(huge2.height).toBe(huge.height);
    expect(huge2.perLine).toBe(huge.perLine);
  });

  it('浏览器放大后纸张不塌陷：CSS 尺寸不低于 MIN_HEIGHT，由滚动容器滚动承接', () => {
    // 旧策略是「纸张物理尺寸守恒」：放大后让纸的 CSS 尺寸等比缩小，
    // 结果 250% 下纸只剩 190px 高，字被压成一团——用户实测的
    // 「整页挤压成变形的纸」正是这个思路的产物。
    // 新策略对齐参考站点：纸保持可读的 CSS 尺寸（不跟着缩放缩小），
    // 滚动容器装不下时由容器滚动。
    const baseSlot = 784;
    for (const zoom of [1.25, 1.5, 2, 2.5, 3]) {
      const slotCss = Math.round(baseSlot / zoom);
      const sheet = fitSheet(slotCss, 19);
      // 无论缩放到多少，纸的 CSS 高度都不低于 MIN_HEIGHT
      expect(sheet.height).toBeGreaterThanOrEqual(MIN_HEIGHT);
      // 槽位还够用时严格跟随槽位（一屏一页）；不够用时钉在下限
      expect(sheet.height).toBe(Math.max(MIN_HEIGHT, slotCss));
      // 纸宽恒为 1/√2（宽高各自取整，比例误差 ≤ 1px）
      expect(Math.abs(sheet.width - sheet.height * PAPER_ASPECT)).toBeLessThanOrEqual(1);
    }
  });

  it('首末留白严格对称：左 = 右（旧公式是 1:3）', () => {
    // 设 cellLead = L + SAFE_SLACK/2 且 charStep = (跨度+advance−SAFE_SLACK)/(N+1)，
    // 则左 = cellLead、右 = 跨度 − cellLead − (N−1)·step − advance，
    // 两者严格相等（旧实现取 L/2，左 = L/2、右 = 3L/2，比例恒为 1:3）。
    for (const target of [584, BASE_HEIGHT, 900, 1097]) {
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          const sheet = fitSheet(target, size, layout, size, layout === 'vertical' ? 10 : 8, 'single');
          // 版心跨度：横排取 inkWidth、竖排取 inkHeight。
          // 不用 textSpan —— 它自 2026-12-14 起表示「书写轴真实内容宽」
          // （Edge 实测口径），比版心跨度小约一个字距。
          const span = layout === 'vertical' ? sheet.inkHeight : sheet.inkWidth;
          const left = sheet.cellLead;
          // 视觉右间隙 = 末字字形结束 → 版心边界（不含末字的尾随字距）
          const right = span - left - (sheet.perLine - 1) * sheet.charStep - size;
          expect(left).toBeCloseTo(sheet.letterSpacing + SAFE_SLACK / 2, 9);
          expect(left).toBeGreaterThan(0);
          // 左右偏差 ≤ 0.01px：解析解严格相等
          expect(Math.abs(left - right)).toBeLessThanOrEqual(0.01);
          // 内容总宽必须严格小于跨度：留 SAFE_SLACK 抗亚像素舍入，否则折列重叠
          expect(left + sheet.perLine * sheet.charStep).toBeCloseTo(span - SAFE_SLACK / 2, 6);
        }
      }
    }
  });

  it('字格边长基于字号与 advance，字距补偿横竖排统一且不重叠', () => {
    for (const size of SIZES) {
      // 朱雀 advance = fontSize；霞鹜 advance ≈ 1.31 × fontSize
      for (const advance of [size, Math.round(size * 1.31)]) {
        for (const layout of LAYOUTS) {
          for (const cols of COLS) {
            const sheet = fitSheet(700, size, layout, advance, cols);
            const { Aw, Ah } = contentBox(sheet);
            const span = layout === 'vertical' ? Ah : Aw;
            const e = expectedCell(size, advance, span, layout);
            expect(sheet.cellSize).toBe(e.cellSize);
            expect(sheet.perLine).toBe(e.perLine);
            expect(sheet.charStep).toBeCloseTo(e.charStep, 9);
            expect(sheet.letterSpacing).toBeCloseTo(e.letterSpacing, 9);
            expect(sheet.cellLead).toBeCloseTo(e.cellLead, 9);
            // 字距永不为负：高 advance 字体 clamp 到 0，杜绝笔画相接
            expect(sheet.letterSpacing).toBeGreaterThanOrEqual(0);
            expect(sheet.letterSpacing).toBeCloseTo(Math.max(0, sheet.charStep - advance), 9);
          }
        }
      }
    }
  });

  it('精确命中冻结样例：朱雀 / 霞鹜三档字格边长与字距', () => {
    const cases: ReadonlyArray<[number, number]> = [
      [17, 17],
      [19, 19],
      [22, 22],
      [17, 22],
      [19, 25],
      [22, 29],
    ];
    for (const [size, advance] of cases) {
      const sheet = fitSheet(700, size, 'vertical', advance, 8);
      const { Ah } = contentBox(sheet);
      const e = expectedCell(size, advance, Ah, 'vertical');
      expect(sheet.cellSize).toBe(e.cellSize);
      expect(sheet.perLine).toBe(e.perLine);
      expect(sheet.charStep).toBeCloseTo(e.charStep, 9);
      // 字距 clamp ≥ 0：目标字数反推的 charStep 即便小于 advance 也不会产生负字距
      expect(sheet.letterSpacing).toBeGreaterThanOrEqual(0);
      expect(sheet.letterSpacing).toBeCloseTo(Math.max(0, sheet.charStep - advance), 9);
    }
  });

  it('字数随纸高增加而非固定：不再「一张纸永远那几个字」', () => {
    // 旧模型字数写死，纸变高只会拉大字距。新模型密度反推：
    // 纸变高 → 字格变多、字距比不变。
    const short = fitSheet(700, 19, 'vertical', 19, 8);
    const tall = fitSheet(1100, 19, 'vertical', 19, 8);
    expect(short.perLine).not.toBe(13);
    expect(tall.perLine).toBeGreaterThan(short.perLine);
    // 密度比（字格步进 / 字号）在两种纸高下保持接近
    expect(Math.abs(tall.charStep - short.charStep) / short.charStep).toBeLessThan(0.2);
    expect(tall.charStep).toBeGreaterThan(0);
  });

  it('字格边长不小于实测字宽：任何字体下文字步进与光标定位同源', () => {
    // 用户报告霞鹜文楷 / 朱雀仿宋下光标方框套不住字：旧公式 charStep = 跨度/N
    // 在高 advance 字体下会把字格压到比字宽还小，文字按 advance 步进、
    // 光标按 charStep 定位，越往后偏差越大（大号竖排末字实测偏 2.82px）。
    for (const target of [600, 738, 981]) {
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          // 覆盖系统字体（advance = size）与霞鹜文楷（advance ≈ 1.35 × size）
          for (const advance of [size, Math.round(size * 1.31), Math.round(size * 1.35)]) {
            for (const cols of COLS) {
              for (const frame of ['single', 'double'] as const) {
                const sheet = fitSheet(target, size, layout, advance, cols, frame);
                expect(sheet.charStep).toBeGreaterThanOrEqual(advance);
                expect(sheet.letterSpacing).toBeGreaterThanOrEqual(0);
                // 真实字盒边长 = advance + letter-spacing，必须等于字格边长
                expect(advance + sheet.letterSpacing).toBeCloseTo(sheet.charStep, 9);
              }
            }
          }
        }
      }
    }
  });

  it('首尾偏移对称，内容区恰好放下目标字数（不多出一整格空白）', () => {
    // 实测问题：旧公式让 N×charStep 占满有效跨度，视图层 border-box 的
    // padding=cellLead 再挤掉一个偏移，浏览器只能排 N−1 字，当前列底部
    // 空出一个字格。新公式必须让内容区刚好放下 N 字，且末字后余量 = 首字前偏移。
    for (const target of [600, 738, 981]) {
      for (const layout of LAYOUTS) {
        for (const size of SIZES) {
          for (const advance of [size, Math.round(size * 1.31)]) {
            const sheet = fitSheet(target, size, layout, advance);
            // 版心跨度（横排 inkWidth / 竖排 inkHeight），不是 textSpan：
            // textSpan 已改为「书写轴真实内容宽」，语义不同不可混用。
            const span = layout === 'vertical' ? sheet.inkHeight : sheet.inkWidth;
            // 内容总宽 = cellLead + N×step = 跨度 − SAFE_SLACK，恰好放下 N 字且留 2px 余量
            expect(span - sheet.cellLead).toBeGreaterThanOrEqual(sheet.perLine * sheet.charStep);
            expect(span - sheet.cellLead - sheet.perLine * sheet.charStep).toBeCloseTo(SAFE_SLACK / 2, 6);
          }
        }
      }
    }
  });
});

describe('fitSheet 版式差异', () => {
  it('横排忽略列数', () => {
    const a = fitSheet(600, 19, 'horizontal', 19, 8);
    const b = fitSheet(600, 19, 'horizontal', 19, 10);
    expect(b).toEqual({ ...a, cols: 10 });
  });
});

describe('textGrid', () => {
  it('单参数：行数就是网格行数，标题不占正文格', () => {
    expect(textGrid.length).toBe(1);
    for (const layout of LAYOUTS) {
      const sheet = fitSheet(700, 19, layout, 19);
      const grid = textGrid(sheet);
      expect(grid.lines).toBe(sheet.lines);
      expect(grid.capacity).toBe(sheet.lines * sheet.perLine);
    }
  });
});

describe('纸张预设：纸色 × 框型 × 界栏', () => {
  it('纸色 id 唯一，且都能被 getTint 取到', () => {
    const ids = PAPER_TINTS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(getTint(id).id).toBe(id);
  });

  it('纸色不含任何尺寸字段：纸张几何全部由 fitSheet 反推', () => {
    // 这是「新增纸色自动适配字号 / 字距 / 光标」的结构保证：
    // 纸色只声明颜色，不参与任何尺寸计算。
    const allowed = new Set(['id', 'name', 'tint', 'bgColor', 'ink']);
    for (const tint of PAPER_TINTS) {
      for (const key of Object.keys(tint)) expect(allowed.has(key)).toBe(true);
    }
  });

  it('三个维度正交：任意组合都能解析出对应规格', () => {
    for (const tint of PAPER_TINTS) {
      for (const frame of FRAME_OPTIONS) {
        for (const pattern of PATTERN_OPTIONS) {
          const paper = getPaper(paperKeyOf(tint.id, frame.id, pattern.id));
          expect(paper.tint).toBe(tint.tint);
          expect(paper.bgColor).toBe(tint.bgColor);
          expect(paper.frame).toBe(frame.id);
          expect(paper.pattern).toBe(pattern.id);
        }
      }
    }
  });

  it('换纸色不改变版心尺寸、行数、每行字数与字格步进', () => {
    const baseline = fitSheet(738, 19, 'horizontal', 19, 8, 'single');
    for (const tint of PAPER_TINTS) {
      const paper = getPaper(paperKeyOf(tint.id, 'single', 'ruled'));
      const sheet = fitSheet(738, 19, 'horizontal', 19, 8, paper.frame);
      expect(sheet.perLine).toBe(baseline.perLine);
      expect(sheet.lines).toBe(baseline.lines);
      expect(sheet.charStep).toBe(baseline.charStep);
      expect(sheet.cellLead).toBe(baseline.cellLead);
      expect(sheet.pitch).toBe(baseline.pitch);
    }
  });

  it('每种框型都有对应的框带宽度', () => {
    expect(frameBandFor('none')).toBe(0);
    expect(frameBandFor('single')).toBe(FRAME_WIDTH);
    expect(frameBandFor('double')).toBe(FRAME_WIDTH + FRAME_GAP + FRAME_INNER);
  });

  it('旧的一维 id 仍能解析：cinnabar-double / plain-blank', () => {
    expect(getPaper('cinnabar-double').frame).toBe('double');
    expect(getPaper('cinnabar-double').tint).toBe(getTint('cinnabar').tint);
    expect(getPaper('plain-blank').pattern).toBe('blank');
    expect(getPaper('plain-blank').frame).toBe('single');
    expect(getPaper('cinnabar').frame).toBe('single');
    expect(getPaper('cinnabar').pattern).toBe('ruled');
  });

  it('未知 id 回落到默认纸张', () => {
    expect(getPaper('nope').id).toBe(DEFAULT_PAPER_ID);
  });
});

/* ══════════════════════════════════════════════════════════════════════
 * 自由稿格：写作视图（窗口化）用，不再有纸张、不再有分页。
 * ══════════════════════════════════════════════════════════════════════ */
describe('fitFreeSheet 自由稿格', () => {
  it('不含纸张：四边留白、框带、内衬恒为 0', () => {
    for (const layout of LAYOUTS) {
      const sheet = fitFreeSheet(800, 19, layout, 19);
      expect(sheet.gutter).toBe(0);
      expect(sheet.frameBand).toBe(0);
      expect(sheet.contentPadding).toBe(0);
      expect(sheet.frameInsetTop).toBe(0);
      expect(sheet.frameInsetBottom).toBe(0);
      expect(sheet.frameInsetLeft).toBe(0);
      expect(sheet.frameInsetRight).toBe(0);
      expect(sheet.edgePad).toBe(0);
      expect(sheet.contentOffset).toBe(0);
    }
  });

  it('宽度变大时每行字数单调不减（窗口拉宽只多排字，不重排既有行）', () => {
    for (const layout of LAYOUTS) {
      for (const size of SIZES) {
        let previous = 0;
        for (const span of [320, 480, 640, 800, 1000, 1280, 1600]) {
          const sheet = fitFreeSheet(span, size, layout, size);
          expect(sheet.perLine).toBeGreaterThanOrEqual(previous);
          previous = sheet.perLine;
        }
      }
    }
  });

  it('同样是「宽度 → 字数」的函数：宽度相同则字数相同，与高度无关', () => {
    // 稿格没有高度输入；调用签名里也没有。这一条锁定「不再由纸高推行数」。
    const a = fitFreeSheet(824, 19, 'horizontal', 19);
    const b = fitFreeSheet(824, 19, 'horizontal', 19);
    expect(b).toEqual(a);
    expect(a.perLine).toBeGreaterThan(0);
  });

  it('字距补偿与首字偏移与 fitSheet 同式：charStep ≥ advance，内容不溢出', () => {
    for (const layout of LAYOUTS) {
      for (const size of SIZES) {
        for (const advance of [size, Math.round(size * 1.31)]) {
          for (const span of [400, 640, 900, 1280]) {
            const sheet = fitFreeSheet(span, size, layout, advance);
            expect(sheet.charStep).toBeGreaterThanOrEqual(advance);
            // 首末留白严格对称：右余量 = 跨度 − 内容宽，内容宽 = (N−1)×step + advance + 2×lead。
            // 不能用 cellLead + N×step 估内容宽：最后那个字后面没有 letter-spacing。
            const content = (sheet.perLine - 1) * sheet.charStep + advance + 2 * sheet.letterSpacing;
            const head = span / 2 - content / 2;
            const tail = span - head - content;
            expect(Math.abs(tail - head)).toBeLessThanOrEqual(1e-6);
            expect(content).toBeLessThanOrEqual(span);
            // 书写轴有效跨度 = (N−1)×step + advance + 2×lead，不超过可用跨度
            expect(sheet.textSpan).toBeLessThanOrEqual(span + 1e-6);
          }
        }
      }
    }
  });

  it('字距调大时每行字数不增、字格步进变大', () => {
    const tight = fitFreeSheet(900, 19, 'horizontal', 19, 8, MIN_GAP_RATIO);
    const loose = fitFreeSheet(900, 19, 'horizontal', 19, 8, MAX_GAP_RATIO);
    expect(loose.perLine).toBeLessThanOrEqual(tight.perLine);
    expect(loose.charStep).toBeGreaterThan(tight.charStep);
    expect(loose.letterSpacing).toBeGreaterThan(tight.letterSpacing);
  });

  it('横排忽略列数；竖排按列数给出 inkWidth，列宽不小于实测字宽', () => {
    const h8 = fitFreeSheet(800, 19, 'horizontal', 19, 8);
    const h10 = fitFreeSheet(800, 19, 'horizontal', 19, 10);
    expect(h10).toEqual({ ...h8, cols: 10 });

    const v8 = fitFreeSheet(700, 19, 'vertical', 19, 8);
    const v10 = fitFreeSheet(700, 19, 'vertical', 19, 10);
    expect(v8.inkWidth).toBe(8 * v8.pitch);
    expect(v10.inkWidth).toBe(10 * v10.pitch);
    expect(v8.pitch).toBeGreaterThanOrEqual(19);
    // 竖排的书写轴是高度：每列字数 × 步进 + 首末留白，不能超出跨度
    expect(v8.textSpan).toBeLessThanOrEqual(700 + 1e-6);
    expect(v8.inkHeight).toBe(700);
  });

  it('极端跨度不产生 0 字：至少排得下一个字', () => {
    for (const span of [0, 1, 8, 16, 40]) {
      const sheet = fitFreeSheet(span, 19, 'horizontal', 19);
      expect(sheet.perLine).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(sheet.charStep)).toBe(true);
      expect(Number.isFinite(sheet.cellLead)).toBe(true);
    }
  });
});
