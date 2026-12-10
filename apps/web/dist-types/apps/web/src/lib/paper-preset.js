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
/** 纸面宽高比（宽 / 高）：1 : √2。 */
export const PAPER_ASPECT = 1 / Math.SQRT2;
/** 行距倍数：字号 × 该值即一行的高度。 */
export const LINE_HEIGHT_RATIO = 1.9;
export const PAPER_PRESETS = [
    { id: 'cinnabar', name: '朱砂笺', tint: '#c8102e', bgColor: '#f7f1e3' },
    { id: 'ink', name: '墨色笺', tint: '#1f1f1f', bgColor: '#f5f2ea' },
    { id: 'indigo', name: '靛青笺', tint: '#2f4a6d', bgColor: '#f2f4f7' },
    { id: 'bamboo', name: '竹青笺', tint: '#3f6b52', bgColor: '#f2f5ef' },
];
/** 默认纸色。 */
export const DEFAULT_PAPER_ID = 'cinnabar';
/** 按 id 取预设；未知 id 回落到默认。 */
export function getPaper(id) {
    return PAPER_PRESETS.find((preset) => preset.id === id) ?? PAPER_PRESETS[0];
}
/** 纸面留白。 */
export const SHEET_PADDING = { padX: 40, padY: 36 };
/** 正文字号（px），与 tokens.css 的三档一致。 */
export const LETTER_FONT_SIZE_PX = { sm: 17, md: 19, lg: 22 };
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
export function fitSheet(targetHeight, fontSize, layout = 'horizontal') {
    // 纸面尺寸：只看可用高度，不含任何字号因素
    const height = Math.max(MIN_HEIGHT, Math.round(targetHeight));
    const width = Math.round(height * PAPER_ASPECT);
    const boxW = width - SHEET_PADDING.padX * 2;
    const boxH = height - SHEET_PADDING.padY * 2;
    // 行距 / 列宽由字号决定：界栏间距跟着字号走
    const pitch = Math.max(16, Math.round(fontSize * LINE_HEIGHT_RATIO));
    if (layout === 'vertical') {
        // 竖排：列宽 = pitch（沿纸宽排），每列字数沿纸高按字号排
        const cols = Math.max(1, Math.floor(boxW / pitch));
        const perLine = Math.max(1, Math.floor(boxH / fontSize));
        return {
            width,
            height,
            padX: SHEET_PADDING.padX,
            padY: SHEET_PADDING.padY,
            pitch,
            lines: cols,
            perLine,
            fontSize,
        };
    }
    // 横排：行距 = pitch（沿纸高排），每行字数沿纸宽按字号排
    const rows = Math.max(1, Math.floor(boxH / pitch));
    const perLine = Math.max(1, Math.floor(boxW / fontSize));
    return {
        width,
        height,
        padX: SHEET_PADDING.padX,
        padY: SHEET_PADDING.padY,
        pitch,
        lines: rows,
        perLine,
        fontSize,
    };
}
/** 从 Sheet 取出纯尺寸。 */
export function sizeOf(sheet) {
    return { width: sheet.width, height: sheet.height, padX: sheet.padX, padY: sheet.padY };
}
/**
 * 单页可写的行数与字数。
 *
 * 标题占一行，所以有标题时正文可用行数 = lines − 1。
 */
export function textGrid(sheet, hasTitle) {
    const lines = Math.max(1, sheet.lines - (hasTitle ? 1 : 0));
    return { lines, capacity: lines * sheet.perLine };
}
