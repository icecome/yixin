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
 *   横排：纸高 = 上下留白 + 行数 × 行距
 *   竖排：纸宽 = 左右留白 + 列数 × 列宽
 * 否则最后一格会溢出或残缺，出现「最后一行没有背景/分割线」。
 * 这里由 fitSheet 按版式分别取整，保证整除。
 *
 * ═══ 四边留白为什么不对称 ═══
 * 传统信笺与书籍版心的留白从不四边等宽：天头（上）比地脚（下）略窄，
 * 两者都明显宽于订口 / 切口（左右）。四边等宽会让纸看起来像「卡片边框」，
 * 而且左右过宽会把每行字数压得太少，正文显得稀疏。
 * 这里按纸高的固定比例给三档目标值，左右窄、上下宽，且下 > 上：
 *   上 5.5%、下 6.6%、左右各 3.6%（基准 = 纸高）
 * 这三个值就是实际内缩：取整余量留在框内，不再摊回框线外侧，
 * 所以留白只由纸高决定，切换字号或版式都不会改变。
 *
 * ═══ 框线与文字之间还有一道内衬 ═══
 * 上面的内缩是「纸边到框线」的距离，框线内侧到第一行文字之间
 * 另有一道 CONTENT_PADDING：文字直接贴住框线会显得局促，
 * 真实信笺的版心也从不与外框等宽。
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

/**
 * 框线内缩量的目标比例（相对纸高）。
 *
 * 数值取传统信笺版心的通行比例：天头 : 地脚 : 左右 ≈ 1 : 1.2 : 0.65。
 * 换算成纸高百分比即 5.5% : 6.6% : 3.6%，左右明显窄于上下，下略宽于上。
 *
 * 这三个值就是实际内缩（纸边到框线）：格子取整的余量并给末端留白，
 * 不再摊回框线外侧，因此留白与字号、版式完全解耦。
 */
export const FRAME_GUTTER_RATIO = { top: 0.055, bottom: 0.066, side: 0.036 } as const;

/** 框线内缩量的下限（px）：小纸下按比例算会贴到框线上，这里兜底。 */
const MIN_GUTTER = { top: 24, bottom: 28, side: 16 } as const;

/**
 * 框线内侧到版心的内衬（px）。
 *
 * 框线是纸的边界，版心是字的边界，两者之间要留一道窄边，
 * 否则第一列字、最后一行字会直接压在框线上，看起来挤。
 * 界栏线也随之收进这道内衬之内，不再顶到框线。
 */
export const CONTENT_PADDING = 10;

/** 外框线宽（px）：外框比界栏线粗，是信笺的惯例。 */
export const FRAME_WIDTH = 3;

/** 正文字号（px），与 tokens.css 的三档一致。 */
export const LETTER_FONT_SIZE_PX = { sm: 17, md: 19, lg: 22 } as const;

/** 一张信纸的完整规格。 */
export interface Sheet {
  /** 纸面宽（px） */
  width: number;
  /** 纸面高（px） */
  height: number;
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
  /** 框线内缩量（纸边到框线）：上边，px */
  frameInsetTop: number;
  /** 框线内缩量：下边，px（信笺惯例下略宽于上） */
  frameInsetBottom: number;
  /** 框线内缩量：左边，px */
  frameInsetLeft: number;
  /** 框线内缩量：右边，px */
  frameInsetRight: number;
}

/** 纸面尺寸（仅宽高，用于布局）。 */
export interface PaperSize {
  width: number;
  height: number;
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

  // 三档目标内缩：以纸高为基准，上下宽、左右窄、下略宽于上
  const targetTop = Math.max(MIN_GUTTER.top, Math.round(height * FRAME_GUTTER_RATIO.top));
  const targetBottom = Math.max(MIN_GUTTER.bottom, Math.round(height * FRAME_GUTTER_RATIO.bottom));
  const targetSide = Math.max(MIN_GUTTER.side, Math.round(height * FRAME_GUTTER_RATIO.side));

  /**
   * 沿一条轴切格子：留白取目标值，取整余量按两侧比例并给留白。
   *
   * ═══ 为什么余量必须并给留白、不能留在框内 ═══
   * 早先的做法是把余量原样留在框内（界栏尾部留白）。后果是框内高度
   * 比「行数 × 行距」多出一截，末行因此比前面的行高一截——肉眼上
   * 就是「最后一行/一列尺寸和别的不一样」。预览页尤其明显，因为
   * 界栏只画到 ink，多出来的那一截是光板。
   *
   * 现在把余量按 leadTarget : trailTarget 的比例分给两端，框内正好
   * 容纳整数格，末行末列与前面完全等宽等高。代价是留白会有不足
   * 一格的浮动（横排横向 ≤ step/2，纵向 ≤ pitch/2），换来的是
   * 网格严丝合缝。
   *
   * @param total 该轴的纸面尺寸
   * @param unit 该轴上一格的尺寸（行距或字步进）
   * @param leadTarget 起端留白目标
   * @param trailTarget 末端留白目标
   */
  const fitAxis = (
    total: number,
    unit: number,
    leadTarget: number,
    trailTarget: number,
  ): { count: number; lead: number; trail: number } => {
    // 框线占两侧，内衬再占两侧：都从可用空间里扣掉
    const frame = fw * 2 + CONTENT_PADDING * 2;
    // 兜底：留白吃掉全部空间时按比例压缩，保证至少放得下一格
    const budget = total - frame - unit;
    const sum = leadTarget + trailTarget;
    const scale = sum > budget && sum > 0 ? Math.max(0, budget) / sum : 1;
    const leadBase = Math.max(0, Math.round(leadTarget * scale));
    const trailBase = Math.max(0, Math.round(trailTarget * scale));

    const avail = total - leadBase - trailBase - frame;
    const count = Math.max(1, Math.floor(avail / unit));
    const residue = Math.max(0, avail - count * unit);

    // 余量按两端目标值等比分配；目标都为 0 时对半分
    const base = leadBase + trailBase;
    const leadShare = base > 0 ? Math.round((residue * leadBase) / base) : Math.floor(residue / 2);
    return {
      count,
      lead: leadBase + leadShare,
      trail: trailBase + residue - leadShare,
    };
  };

  // 横向轴：左右留白对称，取同一目标值
  const horizontalFit = fitAxis(width, layout === 'vertical' ? pitch : step, targetSide, targetSide);
  // 纵向轴：上下各自独立，下略宽于上
  const verticalFit = fitAxis(height, layout === 'vertical' ? step : pitch, targetTop, targetBottom);

  if (layout === 'vertical') {
    // 竖排：沿宽度分列（列宽 = pitch），沿高度排字（步进 = step）
    return {
      width,
      height,
      pitch,
      lines: horizontalFit.count,
      perLine: verticalFit.count,
      fontSize,
      inkWidth: horizontalFit.count * pitch,
      inkHeight: verticalFit.count * step,
      charStep: step,
      frameInsetTop: verticalFit.lead,
      frameInsetBottom: verticalFit.trail,
      frameInsetLeft: horizontalFit.lead,
      frameInsetRight: horizontalFit.trail,
    };
  }

  // 横排：沿高度分行（行距 = pitch），沿宽度排字（步进 = step）
  return {
    width,
    height,
    pitch,
    lines: verticalFit.count,
    perLine: horizontalFit.count,
    fontSize,
    inkWidth: horizontalFit.count * step,
    inkHeight: verticalFit.count * pitch,
    charStep: step,
    frameInsetTop: verticalFit.lead,
    frameInsetBottom: verticalFit.trail,
    frameInsetLeft: horizontalFit.lead,
    frameInsetRight: horizontalFit.trail,
  };
}

/** 从 Sheet 取出纯尺寸。 */
export function sizeOf(sheet: Sheet): PaperSize {
  return { width: sheet.width, height: sheet.height };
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
