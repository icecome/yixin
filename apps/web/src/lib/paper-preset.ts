/**
 * 信纸规格。
 *
 * ═══ 关于纸型比例 ═══
 * A4 / A5 / B5 的宽高比是同一个数：1 : √2 ≈ 0.707。
 * ISO 纸型只是把同一张纸不断对折，比例恒为 1/√2，所以「选 B5 还是 A5」
 * 在比例上没有区别，真正的变量只有方向（竖放 / 横放）和屏幕上的显示尺寸。
 *
 * 本项目取 **竖放 1/√2**（等价于 A4/A5/B5 任一竖放）：
 *   - 竖排是信件的主要场景，竖长纸才放得下足够的列；
 *   - 横排与竖排共用同一张纸，切换版式时纸张不跳；
 *   - 19px 正文下每行约 30 字，接近真实信笺的密度。
 *
 * ═══ 尺寸与网格必须互相整除 ═══
 * 界栏线按 pitch 重复绘制，因此：
 *   横排：纸高必须 = 上下留白 + 行数 × pitch
 *   竖排：纸宽必须 = 左右留白 + 列数 × pitch
 * 否则最后一格会溢出或残缺，出现「最后一行没有背景/分割线」。
 * 这里由 fitSheet 按版式分别取整，保证整除。
 */

/** 版式。 */
export type LetterLayout = 'horizontal' | 'vertical';

/** 纸面宽高比（宽 / 高）：1 : √2。 */
export const PAPER_ASPECT = 1 / Math.SQRT2;

/** 行距倍数：字号 × 该值即一行的高度。 */
export const LINE_HEIGHT_RATIO = 1.9;

/**
 * 行距取整到该值的整数倍。
 *
 * 界栏线是 1px 的重复渐变，只有落整数设备像素时才粗细一致。
 * 常见屏幕缩放 DPR = 1 / 1.25 / 1.5 / 2，取 4 的整数倍可保证
 * pitch × DPR 在这四种情况下都是整数：
 *   4 × 1 = 4、4 × 1.25 = 5、4 × 1.5 = 6、4 × 2 = 8
 * 否则（例如 42 × 1.25 = 52.5）相邻线会落在半像素上，
 * 出现「有的线粗、有的线细」的观感。
 */
const PITCH_QUANTUM = 4;

/** 外框样式：单线 / 双线。 */
export type FrameStyle = 'single' | 'double';

/** 纸张预设：颜色 + 外框线型，不决定行数。 */
export interface PaperPreset {
  id: string;
  name: string;
  /** 外框与界栏线的颜色 */
  tint: string;
  /** 纸面底色 */
  bgColor: string;
  /** 外框线型 */
  frame: FrameStyle;
}

export const PAPER_PRESETS: readonly PaperPreset[] = [
  { id: 'cinnabar', name: '朱砂单线', tint: '#c8102e', bgColor: '#f7f1e3', frame: 'single' },
  { id: 'cinnabar-double', name: '朱砂双线', tint: '#c8102e', bgColor: '#f7f1e3', frame: 'double' },
  { id: 'ink', name: '墨色单线', tint: '#1f1f1f', bgColor: '#f5f2ea', frame: 'single' },
  { id: 'ink-double', name: '墨色双线', tint: '#1f1f1f', bgColor: '#f5f2ea', frame: 'double' },
  { id: 'indigo', name: '靛青单线', tint: '#2f4a6d', bgColor: '#f2f4f7', frame: 'single' },
  { id: 'bamboo', name: '竹青单线', tint: '#3f6b52', bgColor: '#f2f5ef', frame: 'single' },
];

/** 默认纸色。 */
export const DEFAULT_PAPER_ID = 'cinnabar';

/** 按 id 取预设；未知 id 回落到默认。 */
export function getPaper(id: string): PaperPreset {
  return PAPER_PRESETS.find((preset) => preset.id === id) ?? PAPER_PRESETS[0];
}

/** 纸面留白（左右固定；上下会按行距取整，见 fitSheet）。 */
export const SHEET_PADDING = { padX: 40, padY: 36 } as const;

/**
 * 框线内缩量（px）：框线不贴纸边，而是向内缩一圈。
 *
 * 真实纸张不会在裁切边缘画框线——印刷时的框线总在纸面之内，
 * 四周留一圈白边。屏幕上也一样：纸边之外已有衬底色与投影区分「纸」与「桌面」，
 * 框线再贴边会显得像卡片边框而不是信笺。
 */
export const FRAME_INSET = 34;

/** 外框线宽（px）：外框比界栏线粗，是信笺的惯例。 */
export const FRAME_WIDTH = 3;

/** 界栏线宽（px）：比外框细。 */
export const RULE_WIDTH = 1;

/** 正文字号（px），与 tokens.css 的三档一致。 */
export const LETTER_FONT_SIZE_PX = { sm: 17, md: 19, lg: 22 } as const;

/** 一张信纸的完整规格。 */
export interface Sheet {
  /** 纸面宽（px） */
  width: number;
  /** 纸面高（px） */
  height: number;
  /** 左右留白 */
  padX: number;
  /** 上下留白 */
  padY: number;
  /** 行距（横排）或列宽（竖排），px */
  pitch: number;
  /** 行数（横排）或列数（竖排） */
  lines: number;
  /** 每行（横排）或每列（竖排）能写多少字 */
  perLine: number;
  /** 正文字号（px） */
  fontSize: number;
  /** 正文区宽度（整字 / 整列），px */
  inkWidth: number;
  /** 正文区高度（整行 / 整字），px */
  inkHeight: number;
  /** 每字沿书写方向的步进（= 框内宽度 / 每行字数 或 框内高度 / 每列字数） */
  charStep: number;
  /** 框线内缩量（纸边到框线）：水平方向，px */
  frameInsetX: number;
  /** 框线内缩量（纸边到框线）：垂直方向，px */
  frameInsetY: number;
}

/** 纸面尺寸（仅宽高与留白，用于布局）。 */
export interface PaperSize {
  width: number;
  height: number;
  padX: number;
  padY: number;
}

/** 纸高下限，保证极矮视口下仍有可写的纸。 */
const MIN_HEIGHT = 380;

/**
 * 按目标高度生成一张信纸。
 *
 * ═══ 纸张尺寸与字号无关 ═══
 * 纸的宽高**只由可用高度决定**，切换字号不改变纸张大小。
 * 字号只影响两件事：
 *   pitch（行距 / 列宽）= 字号 × 1.9   ← 界栏线间距跟着它变
 *   perLine（每行 / 每列字数）        ← 字号越大装得越少
 * 行数 = ⌊内容区尺寸 / pitch⌋，因此字号变大时行数变少、行距变宽，
 * 而纸面尺寸纹丝不动。
 *
 * ═══ 为什么界栏只画到 lines × pitch ═══
 * 内容区高度通常不是 pitch 的整数倍（差几像素）。
 * 若把界栏铺满整个内容区，最后会多出一条不完整的格子；
 * 只画 lines 条、自顶部起算，每条线都正好落在行边界上。
 *
 * @param targetHeight 期望纸高（由可用空间决定，与字号无关）
 * @param fontSize 正文字号
 * @param layout 版式，决定行数沿哪条轴计
 */
export function fitSheet(
  targetHeight: number,
  fontSize: number,
  layout: LetterLayout = 'horizontal',
  charAdvance = fontSize,
): Sheet {
  // 纸面尺寸：只看可用高度，不含任何字号因素
  const height = Math.max(MIN_HEIGHT, Math.round(targetHeight));
  const width = Math.round(height * PAPER_ASPECT);

  // 行距取整到 4 的倍数：保证 DPR 1 / 1.25 / 1.5 / 2 下线宽一致
  const rawPitch = Math.max(16, Math.round(fontSize * LINE_HEIGHT_RATIO));
  const pitch = Math.max(
    PITCH_QUANTUM,
    Math.round(rawPitch / PITCH_QUANTUM) * PITCH_QUANTUM,
  );
  // 字步进取整到整数：每列 / 每字严格等宽
  const step = Math.max(1, Math.round(charAdvance));
  const fw = FRAME_WIDTH;

  /**
   * 把「框内可用尺寸」压成整数倍，余量全部退回外框之外。
   *
   * 做法：先按最小外间距算可用长度 → 取能放几个 → 反推框内长度 = 个数 × 步进
   *      → 剩下的长度均分到框线外侧（左右 / 上下各一半）。
   *
   * 这样同时满足三个条件：
   *   1. 每个格子严格等宽 / 等高（长度是个数 × 整数步进）；
   *   2. 框线与纸边的距离左右相等、上下相等；
   *   3. 行距是 4 的倍数，界栏线粗细在各 DPR 下一致。
   */
  const fitAxis = (total: number, unit: number): { count: number; inset: number } => {
    const avail = total - FRAME_INSET * 2 - fw * 2;
    const count = Math.max(1, Math.floor(avail / unit));
    const inner = count * unit;
    // 余量均分到两侧；除以 2 后可能带小数，保留即可（不影响格子等分）
    const inset = (total - inner - fw * 2) / 2;
    return { count, inset };
  };

  if (layout === 'vertical') {
    // 竖排：沿宽度分列（列宽 = pitch），沿高度排字（步进 = step）
    const colsFit = fitAxis(width, pitch);
    const rowsFit = fitAxis(height, step);
    const inkW = colsFit.count * pitch;
    const inkH = rowsFit.count * step;
    return {
      width,
      height,
      padX: 0,
      padY: 0,
      pitch,
      lines: colsFit.count,
      perLine: rowsFit.count,
      fontSize,
      inkWidth: inkW,
      inkHeight: inkH,
      frameInsetX: colsFit.inset,
      frameInsetY: rowsFit.inset,
      charStep: step,
    };
  }

  // 横排：沿高度分行（行距 = pitch），沿宽度排字（步进 = step）
  const rowsFit = fitAxis(height, pitch);
  const colsFit = fitAxis(width, step);
  const inkW = colsFit.count * step;
  const inkH = rowsFit.count * pitch;
  return {
    width,
    height,
    padX: 0,
    padY: 0,
    pitch,
    lines: rowsFit.count,
    perLine: colsFit.count,
    fontSize,
    inkWidth: inkW,
    inkHeight: inkH,
    frameInsetX: colsFit.inset,
    frameInsetY: rowsFit.inset,
    charStep: step,
  };
}

/** 从 Sheet 取出纯尺寸。 */
export function sizeOf(sheet: Sheet): PaperSize {
  return { width: sheet.width, height: sheet.height, padX: sheet.padX, padY: sheet.padY };
}

/**
 * 单页可写的行数与字数。
 *
 * 标题占一行，所以有标题时正文可用行数 = lines − 1。
 */
export function textGrid(sheet: Sheet, hasTitle: boolean): { lines: number; capacity: number } {
  const lines = Math.max(1, sheet.lines - (hasTitle ? 1 : 0));
  return { lines, capacity: lines * sheet.perLine };
}














