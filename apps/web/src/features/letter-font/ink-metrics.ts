/**
 * 光标与字形墨迹的几何关系。
 *
 * ═══ 两条路线，各自的前提 ═══
 *
 * 【参考站点（古鉴）】字号 = 字格高度（`font-size = cellH`），于是每个字
 * 天然铺满格子、格子边缘就是字形边缘，光标直接取格子 rect（`g.x/g.y/g.w/g.h`），
 * 零测量、零偏移。它之所以永不错位，是因为**字号和格子被同一个数绑定**：
 * 字变了格子跟着变，格子变了字号跟着变，两者不可能分叉。
 * 代价是字号不可独立调节——用户只能改「格子大小」，不能单独调「字号」。
 *
 * 【本项目】字号是用户滑块（14–32px），字格由版心跨度反推：
 *   charStep = (跨度 + advance − SAFE_SLACK) / (N + 1)
 * 两者解耦，因此**必须**额外计算「字形在格子里的位置」，否则框套不住字。
 * 这是功能更强（字号、字距、列数各自可调）带来的必然成本。
 *
 * ═══ 为什么当前实现仍然会越界 ═══
 * 逐字像素扫描（3 字体 × 3 字号，共 9 组，每组 46 个字）显示墨迹并集
 * 相对字格是**不对称**的：
 *   横向 L 0.28 / R 32.10（advance = 32）—— 墨迹右缘比 advance 多出 0.1px
 *   纵向 T 19.93 / B 50.75（行盒 68.22，中心 34.11）—— 墨迹中心在 35.3，
 *        比行盒中心低 1.2px，且墨迹高 30.8 > 1em
 * 旧实现取「边长 = 1em + 2px，中心 = 行盒中心 + 0.09em」，纵向余量只剩
 * 0.07px，任何字体差异（朱雀仿宋墨迹更靠下）都会让它顶出框外。
 *
 * ═══ 当前方案：按实测比例定框，纵向对齐字形墨迹中心 ═══
 * 关键数字（逐字像素扫描的并集）：
 *   墨迹最大宽 32.10 / advance 32   ⇒ 1.003em
 *   墨迹最大高 30.8  / 字号   32   ⇒ 0.963em
 *   横排墨迹中心低于行盒中心 0.3~0.9px ⇒ 平均 0.03em
 *   竖排墨迹中心比矩形中心高 1.2~2.5px ⇒ 由 verticalInkCenterOf 实测
 * 因此：
 *   side       = 1.12em + 2px        （覆盖 1.003em 的宽，两侧各留约 0.06em）
 *   横排纵向   = 行盒中心 + 0.03em    （对齐墨迹中心）
 *   竖排书写轴 = 笔位原点 + verticalInkCenterOf(...)
 *   cellLead   = 由 paper-preset 下发，保证框在书写轴上不越出字格
 */

/**
 * 光标方框边长 / 字号。
 *
 * 1.12 = 墨迹最大宽 1.003em + 两侧各 0.058em 余量。
 * 取整到 1.12 而不是 1.00：旧值 1.00 + 2px 在 32px 下只有 34px，
 * 而墨迹实测 32.1px 宽，纵向 30.8px 高——数字上勉强够，但任何字体
 * 或渲染差异都会顶出框。1.12 给出约 2px/边 的确定余量。
 */
export const CARET_RATIO = 1.12;

/** 光标方框比字号额外多出的固定留白（px），吸收亚像素舍入。 */
export const CARET_PAD = 2;

/**
 * 字形墨迹中心相对行盒中心的纵向偏移（em）。
 *
 * 逐字像素扫描（19 个汉字 × 3 档字号，剪掉裁剪框的小数偏移后统计）：
 *   14px：墨迹 T 8.70~10.70、B 20.90~21.80 ⇒ 中心 +0.63px（0.0451em）
 *   19px：墨迹 T 10.60~13.40、B 27.20~28.40 ⇒ 中心 +0.31px（0.0164em）
 *   32px：墨迹 T 20.10~24.60、B 47.80~49.90 ⇒ 中心 +0.89px（0.0278em）
 * 三者取平均 0.0298em。这个偏移来自「字体盒在行盒内垂直居中，但汉字重心
 * 偏上」，所以恒为正、且随字号线性缩放。
 *
 * ═══ 为什么不能取大一点求保险 ═══
 * 上一版取 0.05em（= 1.6px @32px），比实测平均多出 0.6~0.7px，
 * 肉眼就是「光标整体偏下、字贴着框的上半部」。纵向余量由 side 与 drop
 * 共同决定，drop 多给的量不会变成安全余量，只会让框下移。
 */
export const INK_DROP_RATIO = 0.03;

/** 参考字符：笔画铺满字面的汉字，代表「典型字的墨迹尺寸」。 */
const REFERENCE_CHARS = ['国', '永', '田', '古'];

let context: CanvasRenderingContext2D | null = null;
let cachedKey = '';
const cache = new Map<string, number>();

function ensureContext(): CanvasRenderingContext2D | null {
  if (context !== null) return context;
  if (typeof document === 'undefined') return null;
  try {
    context = document.createElement('canvas').getContext('2d');
  } catch {
    context = null;
  }
  return context;
}

/**
 * 只取字体族列表里的第一个族名。
 *
 * canvas 的 ctx.font 不接受带多个 fallback 的族列表（Chrome 会解析失败并
 * 回落默认字体，量出的值不可用）；本项目字体都是单族加载的 webfont，
 * 取首项即可，且与 DOM 实际渲染的字体一致。
 */
function primaryFamily(fontFamily: string): string {
  const first = fontFamily.split(',')[0]?.trim() ?? '';
  return first.replace(/^["']|["']$/g, '') || 'sans-serif';
}

/** 光标方框边长（px）。 */
export function caretSideOf(fontSize: number, fallback: number): number {
  if (!(fontSize > 0)) return fallback;
  return Math.round(fontSize * CARET_RATIO + CARET_PAD);
}

/** 行盒内字形墨迹中心的纵向位置（px，相对行盒顶部）。 */
export function inkCenterOf(fontSize: number, pitch: number): number {
  return pitch / 2 + fontSize * INK_DROP_RATIO;
}

/**
 * 竖排：字形墨迹中心相对「笔位原点」（= Range 矩形 top）的偏移（px）。
 *
 * 竖排的笔位原点在矩形顶部，墨迹中心 = 字体盒顶 + 该字墨迹上沿 + 墨迹高/2
 * = fontAscent − ascent + (ascent + descent)/2 = fontAscent + (descent − ascent)/2。
 * 它**不等于**矩形中心：矩形高 = charStep（比字形大一圈）。实测 32px：
 *   霞鹜文楷 墨迹中心 22.70、矩形中心 25.19 → 偏上 2.49px
 *   朱雀仿宋 墨迹中心 20.48、矩形中心 25.19 → 偏上 4.71px
 * 直接用矩形中心会让方框整体偏低——「又稍微靠下」正是这条。
 *
 * 量不出来时（jsdom / 无 canvas）退回矩形中心，与旧行为一致。
 */
export function verticalInkCenterOf(
  fontFamily: string,
  fontSize: number,
  step: number,
): number {
  const ctx = ensureContext();
  if (ctx === null) return step / 2;
  const key = `${fontSize}|${fontFamily}|vcenter`;
  if (cachedKey !== key) {
    cachedKey = key;
    cache.clear();
  }
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  try {
    ctx.font = `${fontSize}px ${primaryFamily(fontFamily)}`;
    let sum = 0;
    for (const char of REFERENCE_CHARS) {
      const m = ctx.measureText(char);
      const ascent = m.actualBoundingBoxAscent ?? 0;
      const descent = m.actualBoundingBoxDescent ?? 0;
      const fontAscent = m.fontBoundingBoxAscent ?? fontSize;
      sum += fontAscent + (descent - ascent) / 2;
    }
    const center = sum / REFERENCE_CHARS.length;
    if (!(center > 0)) return step / 2;
    cache.set(key, center);
    return center;
  } catch {
    return step / 2;
  }
}
