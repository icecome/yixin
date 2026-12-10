/**
 * 信纸规格（仿古信笺）。
 *
 * 参照传统信笺的真实几何：
 *   八行笺 19×29cm，纸面固定分 8 行（竖排为 8 列）
 *   十行笺 20×29cm，纸面固定分 10 行
 *
 * 关键约定：**行数是纸张的固有属性，不随字号变化**。
 * 这是真实信纸的行为——行距由纸决定，字写多大是书写者的事。
 * 字号只影响「一行能写多少字」，不影响行距。
 *
 * 因此行距 = 内容区尺寸 / 行数，与字号解耦：
 *   横排：行距 = 内容区高 / 行数
 *   竖排：列宽 = 内容区宽 / 列数（vertical-rl 下 line-height 即列宽）
 */

export type PaperKind = 'ruled' | 'blank';

export interface PaperPreset {
  id: string;
  name: string;
  /** 行数（竖排即列数） */
  cols: number;
  /** 界栏颜色 */
  lineColor: string;
  /** 单线 / 双线外框 */
  frame: 'single' | 'double';
  /** 纸面底色 */
  bgColor: string;
  /** 是否隐藏界栏（空白笺） */
  hideLines?: boolean;
}

/**
 * 纸面尺寸（px）。
 *
 * 基准取 A5（14.8×21cm，比例 0.705）——国际标准信纸尺寸，
 * 也是手写信最常用的规格。
 *
 * 两种版式按真实纸张的方向摆放：
 *   横排 → A5 横放（比例 1.42）：795×560，几乎填满 836px 的可用宽度
 *   竖排 → A5 竖放（比例 0.705）：480×680，天然窄长
 *
 * 高度都控制在 560~680px：一屏内能看到完整一页，不用滚动。
 * 宽度按比例反推，不照抄参考站的像素值——参考站的 19×29cm 是毛笔信笺，
 * 比 A5 更窄长，直接搬过来在 1200px 容器里会留大片空白。
 */
export const PAPER_SIZE = {
  /** 横排：A5 横放比例 1.42，795 / 560 */
  horizontal: { width: 795, height: 560, padX: 44, padY: 40 },
  /**
   * 竖排：与横排等高，只改宽度。
   * 高度统一 560 是关键——切换版式时纸张不跳，视线不用重新适应。
   * 宽度 480 让 8 列各得 50px，是横排的一半多一点。
   */
  vertical: { width: 480, height: 560, padX: 40, padY: 40 },
} as const;

/** 内容区尺寸：纸面减去内边距。 */
export function contentBox(layout: 'horizontal' | 'vertical'): {
  width: number;
  height: number;
} {
  const size = PAPER_SIZE[layout];
  return {
    width: size.width - size.padX * 2,
    height: size.height - size.padY * 2,
  };
}

/**
 * 行距（横排）或列宽（竖排）。
 *
 * 由纸张行数决定，与字号无关。
 */
export function linePitch(preset: PaperPreset, layout: 'horizontal' | 'vertical'): number {
  const box = contentBox(layout);
  const extent = layout === 'vertical' ? box.width : box.height;
  return extent / preset.cols;
}

/**
 * 单行（单列）能写多少字。
 *
 * 这一步才用到字号：字号越大，一行装的字越少。
 */
export function charsPerLine(
  preset: PaperPreset,
  fontSizePx: number,
  layout: 'horizontal' | 'vertical',
): number {
  const box = contentBox(layout);
  const extent = layout === 'vertical' ? box.height : box.width;
  return Math.max(1, Math.floor(extent / Math.max(1, fontSizePx)));
}

/** 单页容量 = 每行字数 × 行数。 */
export function capacityOf(
  preset: PaperPreset,
  fontSizePx: number,
  layout: 'horizontal' | 'vertical',
): number {
  return charsPerLine(preset, fontSizePx, layout) * preset.cols;
}

/**
 * 预设信纸。
 *
 * 颜色沿用传统信笺：朱砂红 #c8102e、墨黑 #000000、仿古纸底 #f2e9d8。
 * 注意：朱砂红只出现在信纸界栏上，不属于全站强调色体系，
 * 因此不放进 tokens，而是作为纸张属性随预设下发。
 */
export const PAPER_PRESETS: readonly PaperPreset[] = [
  {
    id: 'red-8',
    name: '仿古红八行',
    cols: 8,
    lineColor: '#c8102e',
    frame: 'single',
    bgColor: '#f2e9d8',
  },
  {
    id: 'black-8',
    name: '墨黑八行',
    cols: 8,
    lineColor: '#1a1a1a',
    frame: 'single',
    bgColor: '#f2e9d8',
  },
  {
    id: 'red-10',
    name: '仿古红十行',
    cols: 10,
    lineColor: '#c8102e',
    frame: 'single',
    bgColor: '#f2e9d8',
  },
  {
    id: 'black-10',
    name: '墨黑十行',
    cols: 10,
    lineColor: '#1a1a1a',
    frame: 'single',
    bgColor: '#f2e9d8',
  },
  {
    id: 'double-red-8',
    name: '双线红八行',
    cols: 8,
    lineColor: '#c8102e',
    frame: 'double',
    bgColor: '#f2e9d8',
  },
  {
    id: 'double-black-8',
    name: '双线黑八行',
    cols: 8,
    lineColor: '#1a1a1a',
    frame: 'double',
    bgColor: '#f2e9d8',
  },
  {
    id: 'blank-red',
    name: '空白红框',
    cols: 8,
    lineColor: '#c8102e',
    frame: 'single',
    bgColor: '#f2e9d8',
    hideLines: true,
  },
  {
    id: 'blank-black',
    name: '空白黑框',
    cols: 8,
    lineColor: '#1a1a1a',
    frame: 'single',
    bgColor: '#f2e9d8',
    hideLines: true,
  },
];

/** 正文字号（px），与 tokens.css 的三档保持一致。 */
export const LETTER_FONT_SIZE_PX = { sm: 17, md: 19, lg: 22 } as const;

/** 默认信纸：仿古红八行。 */
export const DEFAULT_PAPER_ID = 'red-8';

/** 按 id 取预设；未知 id 回落到默认。 */
export function getPaper(id: string): PaperPreset {
  return PAPER_PRESETS.find((preset) => preset.id === id) ?? PAPER_PRESETS[0];
}
