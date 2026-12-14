/**
 * 信纸规格与几何内核。
 *
 * ═══ 关于纸型比例 ═══
 * A4 / A5 / B5 的宽高比都是同一个数：1 : √2 ≈ 0.707。
 * ISO 纸型只是把同一张纸不断对折，比例恒为 1/√2，所以「选 B5 还是 A5」
 * 在比例上没有区别，真正的变量只有方向（竖放 / 横放）和屏幕上的显示尺寸。
 *
 * 本项目取 **竖放 1/√2**（等价于 A4/A5/B5 任一竖放）：
 *   - 竖排是信件的主要场景，竖长纸才放得下足够的列；
 *   - 横排与竖排共用同一张纸，切换版式时纸张不跳；
 *   - 19px 正文下每行约 30 字，接近真实信笺的密度。
 *
 * ═══ 纸面尺寸恒定 ═══
 * height = clamp(round(targetHeight), MIN_HEIGHT, MAX_HEIGHT)，
 * width = round(height / √2)。
 * 只有目标高度决定纸面尺寸；字号、字体（charAdvance）、版式、列数、框型
 * 一概不参与推导。因此切换任何排版选项，纸面宽高与四边留白都零漂移。
 *
 * ═══ 浏览器缩放：纸不缩、滚动容器滚 ═══
 * targetHeight 来自槽位实测，而槽位 = 滚动容器可视高 − 顶栏 − 标题 −
 * 工具栏 − 翻页器，装饰全是固定 CSS 像素。放大到 250% 时容器只剩 432×280，
 * 装饰吃光高度，槽位实测为 0，纸张退化到兜底值再被 overflow 裁掉——用户
 * 看到的「整页挤压成一张变形的纸」就是这个。参考站点的做法相反：纸保持
 * 可读尺寸，超出的部分让滚动容器滚动。所以 MIN_HEIGHT 取「19px 正文仍排得
 * 下 10 字」的可读下限，视图层给槽位同样的 min-height，布局自然撑出滚动条。
 *
 * ═══ 四边留白恒定 ═══
 * 纸边到框线的距离四边完全相等：G = clamp(round(纸高 × 4.5%), 24, 56)。
 * 它只由纸高决定。四个 frameInset* 字段保留兼容旧调用方，但值恒为 G。
 *
 * ═══ 版心：框内缘之间，直接等分 ═══
 * 版心边界就是框内缘（不是固定的 gutter+9 预算），按框型取：
 *   单线 B = G + 4                   （外粗框内缘）
 *   双线 B = G + 4 + 6 + 2 = G + 12  （外粗框 + 间隙 + 内细框内缘）
 *   Aw = width  − 2×B
 *   Ah = height − 2×B
 * Aw / Ah 只由纸高与框型决定，与字号、字体、列数无关。
 * 纸张尺寸与四边留白 G 依旧只由纸高决定，框型零影响。
 * 所有框线宽度都取整数（外框 4 / 内框 1 / 界栏 1.5 的 border 另计），
 * 避免浏览器把 1.5px border 舍入成 1px 造成版心与框内缘错位。
 *
 * ═══ 首末行 / 列与中间行列等距 ═══
 * 界栏线由 ::after 的 repeating-linear-gradient 绘制，第一条线落在
 * 「背景原点 + pitch」，之后每 pitch 一条，共 N 条。背景原点由视图层的
 * --rule-axis-start 补到框内缘（单线 = 0；双线 = 1px 内细框补偿）。
 * 关键：格距 pitch = 版心 / N，且版心 = 框内缘之间的跨度，于是
 *   首格   = 首框内缘 → 第一条线 = pitch
 *   中间格 = 相邻两线            = pitch
 *   末格   = 最后一条线 → 末框内缘 = 版心 − (N−1)×pitch = pitch
 * 三者严格相等。旧版版心按固定 gutter+9 算，与框内缘(单线 4 / 双线 12)
 * 错位 5px / 2px，误差全挤到末格，表现为「底部多一条特别窄的条」。
 * 双线内框旧口径 1.5px 被浏览器舍入成 1px，而版心仍按 1.5px 算，
 * 0.5px 错位让界栏末线与内细框分离，视觉上「多一条框线」；内框改整数后消失。
 * 现在界栏总长（extent = N×pitch = 版心）恰好铺满框内缘之间，末格消失。
 *
 * ═══ 横排：等分格距，末行末列等高 ═══
 * 先用 q4(max(16, round(fontSize × 1.9))) 探测行数 lines，
 * 再把 Ah 精确等分为 lines 份作为 rowPitch；横向同理按 charAdvance
 * 等分 Aw 得到 colStep。格距允许非整数，取整余量由格距吸收，
 * 保证界栏精确填满版心、末行与前序行等高。
 *
 * ═══ 字数由「字格密度」反推，不写死 ═══
 * 旧版把每行 / 每列字数写死成 TARGET_PER_LINE（横排 19/17/14、竖排 28/25/22）。
 * 这在「基准纸高 738」下没问题，但纸面一变大就全错：字数不变、跨度变大，
 * 多出来的空间全被分给字距与边缘留白。实测 19px 横排：
 *   纸高 584 → 17 字，字距  0.3px（边缘还能再放 0.94 字）
 *   纸高 784 → 17 字，字距  7.2px（还能再放 1.20 字）
 *   纸高 1097 → 17 字，字距 17.9px（还能再放 1.61 字）
 *   纸高 1224 → 17 字，字距 22.2px（还能再放 1.78 字）
 * 用户看到的就是「左右 / 上下留白很大、却放不下一个字，到底部就换行」。
 *
 * 新模型：格数 = floor(版心跨度 / 字格目标边长)，字格边长只由字号决定。
 * 于是「字距 / 字号」这个**密度比**在任意纸面尺寸下恒定：
 * 纸变大 → 格数变多，字距比不变，观感不变。
 * 实测该公式在基准纸高 738 下恰好命中 19/17/14 与 28/25/22，
 * 因此 TARGET_PER_LINE 降级为「基准尺寸回归断言」，不再是输入。
 *
 * 为什么不让字号跟着纸面放大：字号是用户显式选择（小/中/大 = 17/19/22），
 * 悄悄放大到 28px 会让侧栏的「字号 中」说谎。密度反推只改格数，不改字号，
 * 既保证任意屏幕都排满，又不篡改用户的选择。
 *
 * ═══ 正方形字格：字居中、光标完整覆盖一格 ═══
 * 旧模型是「连续文本流 + 界栏可视化」：字宽步进 ≈ 字号、行距 ≈ 1.9×字号，
 * 于是字格是「字号宽 × 行距高」的长方形，字符肩挨肩、首字贴框线，
 * 光标也只能是 cell × pitch 的长方形顶着行线——用户明确否定了这个结果。
 * 参考网站的实际观感是：每个字独占一个正方形格，字在格中居中、四周留白，
 * 光标是正方形完整覆盖一个字格，不贴任何界栏线。
 *
 * 新模型引入独立的正方形字格：
 *   cellSize = max(round(fontSize × CELL_RATIO),
 *                  charAdvance + max(2, round(fontSize × MIN_GAP_RATIO)))
 *   格数     = max(1, floor(版心跨度 / cellSize))                 （密度反推，不写死）
 *   charStep = (版心跨度 + charAdvance) / (格数 + 1)             （见下方推导）
 *   letterSpacing = charStep − charAdvance                       （字距补偿 ≥ 0）
 *   cellLead      = letterSpacing / 2                            （首字偏移 = 半个字距）
 *   edgePad       = 0                                            （留白已由 cellLead 承担）
 *
 * ═══ 为什么是 (跨度 + advance)/(格数+1) 而不是 跨度/格数 ═══
 * 视图层的 .row 是 border-box，首字偏移写进 padding-top / padding-left。
 * CSS 给每个字符的 advance 之后都加 letter-spacing，所以真实字盒边长
 * = charAdvance + letterSpacing = charStep，N 个字占据 N×charStep。
 * 要求「N 个字 + 两端各 cellLead 的居中偏移」恰好铺满版心跨度：
 *   N×charStep + 2×cellLead = 版心跨度
 *   cellLead = (charStep − charAdvance)/2
 *   ⇒ (N+1)×charStep = 版心跨度 + charAdvance
 *   ⇒ charStep = (版心跨度 + charAdvance)/(N+1)
 * 若仍用 charStep = 跨度/N，则 N×charStep 已把跨度占满，padding 再挤
 * 掉一个 cellLead，浏览器只能排下 N−1 个字，末字被挤到下一行/列——实测
 * 表现为「底部多出一整个字格的空白」。
 *
 * ═══ 为什么不能额外扣 edgePad ═══
 * 半字距的 cellLead 已经提供了首末留白。再扣一段 edgePad 会让版心变小，
 * 少排一个字，同时框内缘到首字之间多出一段纯 padding 空白——
 * 这正是用户反馈的「左右 / 上下留白很大，却放不下一个字」。
 * 因此 edgePad 恒为 0，所有留白统一由 cellLead 承担。
 *
 * 字格边长 charStep 是正方形：横排沿水平步进、在 pitch 高的行内垂直居中；
 * 竖排沿垂直步进、在 pitch 宽的列内水平居中。光标取 charStep × charStep
 * 正方形，落在字格中心，既不顶行线也不顶列线。
 */

/** 版式。 */
export type LetterLayout = 'horizontal' | 'vertical';

/** 纸面宽高比（宽 / 高）：1 : √2。 */
export const PAPER_ASPECT = 1 / Math.SQRT2;

/** 横排探测行数用的行距倍数：字号 × 该值。 */
export const LINE_HEIGHT_RATIO = 1.9;

/**
 * 竖排保底字距比例（相对字号）：在字体自然 advance 之上叠加的可见间隙。
 * 必须为正且足够覆盖高字面率字体（霞鹜文楷 / 朱雀仿宋）的 ink 溢出，
 * 否则相邻字笔画相接，视觉上表现为「顶部字符重叠」。
 * 新字格模型已改用 CELL_RATIO / MIN_GAP_RATIO 统一横竖排，此常量仅保留兼容。
 */
export const VERTICAL_GAP_RATIO = 0.15;

/**
 * 内容区安全余量（px）。
 *
 * 内容总宽 = cellLead + N×charStep 必须严格小于版心跨度，否则浏览器按
 * 亚像素排版时（letter-spacing 会做舍入，实测 DPR=1.25 下每字累积 +0.02px）
 * 末字会溢出 .row，浏览器就在同一行内折出新的一列——表现为两列字叠在
 * 一起、笔画糊成一团。留 2px 余量可吸收任何舍入误差，代价是首末留白
 * 各增加 1px，肉眼不可辨。
 */
export const SAFE_SLACK = 2;

/**
 * 正方形字格目标边长（相对字号）。
 * 字格边长 = charStep，字在格内居中、四周留白，光标完整覆盖一个字格。
 * 取 1.35：字距约 0.35×字号，既疏朗又不至于像旧版 1.9×行距那样空旷。
 */
export const CELL_RATIO = 1.35;

/**
 * 字距（相对字号）：用户可调的「字间空隙 / 字号」比例。
 *
 * 0.18 是防重叠的物理下界（= MIN_GAP_RATIO），也是默认值：
 * 再小相邻字的 ink 就会相接；用户可在 [0.18, 0.9] 之间调大。
 * 字距只改「格子有多疏」，不改字号，所以放大字距不会让字变大。
 */
export const DEFAULT_GAP_RATIO = 0.18;

/** 字距上限（相对字号）：再大一行放不下几个字。 */
export const MAX_GAP_RATIO = 0.9;

/**
 * 字与字之间的最小间隙（相对字号）。
 * 字格边长同时受此约束：cellSize ≥ charAdvance + minGap。
 * 高 advance 字体（霞鹜文楷 ≈1.35em）仅靠字号比例会被压到重叠，
 * 这条硬下界保证任何字体相邻字 ink 都留有可见间隙。
 */
export const MIN_GAP_RATIO = 0.18;

/**
 * 版心边缘到首字格的留白比例（历史常量，已不再参与 fitSheet 计算）。
 *
 * 新模型的边缘留白完全由 `cellLead = letterSpacing / 2` 承担：
 * 首字格内居中天然产生「半个字距」的留白，且与末字后的余量严格相等。
 * 若再额外扣一段 edgePad，会把留白算两遍——版心变小、少排一个字，
 * 而框内缘到首字之间又多出一段纯 padding 的空白。
 * 保留常量仅为兼容旧调用方与回归断言。
 */
export const CELL_EDGE_RATIO = 0.45;

/**
 * 行距探测值取整到该值的整数倍。
 *
 * 界栏线是 1px 的重复渐变，只有落整数设备像素时才粗细一致。
 * 常见屏幕缩放 DPR = 1 / 1.25 / 1.5 / 2，取 4 的整数倍可保证
 * pitch × DPR 在这四种情况下都是整数。仅用于探测行数。
 */
export const PITCH_QUANTUM = 4;

/** 外框样式：单线 / 双线 / 无框（只留界栏）。 */
export type FrameStyle = 'single' | 'double' | 'none';

/**
 * 界栏图案。
 *
 * ruled  横线（竖排时自动转成竖线）—— 传统信笺
 * blank  无界栏，只留外框
 *
 * 两种图案都只改「画什么」，不改「格子在哪」：pitch / charStep / cellLead
 * 仍由 fitSheet 按字号与版心反推，因此换图案不会影响每行字数、字距与光标。
 */
export type PaperPattern = 'ruled' | 'blank';

/**
 * 纸色：底色 + 框线色 + 可选墨色。
 *
 * 只声明颜色，不含框型与图案——三者正交，由用户在界面上分别选择。
 */
export interface PaperTint {
  id: string;
  name: string;
  /** 外框与界栏线的颜色 */
  tint: string;
  /** 纸面底色 */
  bgColor: string;
  /**
   * 正文墨色，默认近黑。
   * 深色纸必须换成浅色，否则字与纸同色。
   */
  ink?: string;
}

/**
 * 纸色表。
 *
 * ═══ 为什么拆成「纸色 × 框型 × 界栏」三维 ═══
 * 旧实现是「一维预设表」，每加一种组合就多一张卡片：6 种颜色 × 2 种框型
 * 已经是 14 张卡，侧栏因此出现滚动条。三者本来正交——换颜色不该改框型，
 * 换框型不该改颜色——所以拆成三个独立控件，卡片总数从 14 降到 7 + 3 + 2。
 *
 * 纸色只声明颜色，**不含任何尺寸**：纸张宽高、行数、每行字数、字格步进、
 * 字距补偿全部由 fitSheet 从字号 + 版心跨度反推，因此任何纸色都天然适配
 * 当前的字号、字距、光标与分页，不需要单独调参。
 */
export const PAPER_TINTS: readonly PaperTint[] = [
  { id: 'cinnabar', name: '朱砂', tint: '#c8102e', bgColor: '#f7f1e3' },
  { id: 'ink', name: '墨色', tint: '#1f1f1f', bgColor: '#f5f2ea' },
  { id: 'indigo', name: '靛青', tint: '#2f4a6d', bgColor: '#f2f4f7' },
  { id: 'bamboo', name: '竹青', tint: '#3f6b52', bgColor: '#f2f5ef' },
  { id: 'kraft', name: '牛皮', tint: '#8a5a2b', bgColor: '#e8dcc8' },
  { id: 'sakura', name: '樱粉', tint: '#c9768c', bgColor: '#fdf3f5' },
  { id: 'plain', name: '素白', tint: '#9aa0a6', bgColor: '#ffffff' },
];

/** 框型选项（界面顺序）。 */
export const FRAME_OPTIONS: readonly { id: FrameStyle; name: string }[] = [
  { id: 'single', name: '单线' },
  { id: 'double', name: '双线' },
  { id: 'none', name: '无框' },
];

/** 界栏选项（界面顺序）。 */
export const PATTERN_OPTIONS: readonly { id: PaperPattern; name: string }[] = [
  { id: 'ruled', name: '横线' },
  { id: 'blank', name: '无格' },
];

/**
 * 解析后的纸张规格：三个维度的组合结果。
 *
 * 视图层只消费这个对象（颜色 / 框型 / 图案 / 墨色），与「用户怎么选出来」
 * 无关，所以拆维不会影响任何渲染逻辑。
 */
export interface PaperPreset {
  /** 组合 id：`纸色:框型:界栏` */
  id: string;
  /** 展示名：纸色 + 框型 + 界栏，如「朱砂双线」 */
  name: string;
  tint: string;
  bgColor: string;
  frame: FrameStyle;
  pattern: PaperPattern;
  ink?: string;
}

/** 默认纸色 / 框型 / 界栏。 */
export const DEFAULT_PAPER_TINT = 'cinnabar';
export const DEFAULT_PAPER_FRAME: FrameStyle = 'single';
export const DEFAULT_PAPER_PATTERN: PaperPattern = 'ruled';

/** 组合 id。 */
export function paperKeyOf(tintId: string, frame: FrameStyle, pattern: PaperPattern): string {
  return `${tintId}:${frame}:${pattern}`;
}

/** 默认纸张的组合 id。 */
export const DEFAULT_PAPER_ID = paperKeyOf(
  DEFAULT_PAPER_TINT,
  DEFAULT_PAPER_FRAME,
  DEFAULT_PAPER_PATTERN,
);

/** 按纸色 id 取纸色；未知 id 回落到默认。 */
export function getTint(id: string): PaperTint {
  return PAPER_TINTS.find((tint) => tint.id === id) ?? PAPER_TINTS[0];
}

/**
 * 把组合 id 解析成纸张规格。
 *
 * 兼容旧的一维 id（如 `cinnabar-double`）：按 `-double` 后缀识别框型，
 * 其余部分当纸色。旧 id 只在历史草稿里可能出现，这里保留一条解析路径，
 * 避免老草稿打开后纸张回落到默认。
 */
export function getPaper(id: string): PaperPreset {
  const parts = id.split(':');
  let tintId = parts[0];
  let frame: FrameStyle = DEFAULT_PAPER_FRAME;
  let pattern: PaperPattern = DEFAULT_PAPER_PATTERN;

  if (parts.length === 3) {
    frame = FRAME_OPTIONS.some((option) => option.id === parts[1])
      ? (parts[1] as FrameStyle)
      : DEFAULT_PAPER_FRAME;
    pattern = PATTERN_OPTIONS.some((option) => option.id === parts[2])
      ? (parts[2] as PaperPattern)
      : DEFAULT_PAPER_PATTERN;
  } else if (tintId.endsWith('-double')) {
    tintId = tintId.slice(0, -'-double'.length);
    frame = 'double';
  } else if (tintId.endsWith('-blank')) {
    tintId = tintId.slice(0, -'-blank'.length);
    pattern = 'blank';
  }

  const tint = getTint(tintId);
  return {
    id: paperKeyOf(tint.id, frame, pattern),
    name: `${tint.name}${FRAME_OPTIONS.find((o) => o.id === frame)?.name ?? ''}`,
    tint: tint.tint,
    bgColor: tint.bgColor,
    frame,
    pattern,
    ink: tint.ink,
  };
}

/** 四边留白比例（基准 = 纸高）。 */
export const GUTTER_RATIO = 0.045;

/** 四边留白下限（px）：小纸下防止文字贴到纸边。 */
export const GUTTER_MIN = 24;

/** 四边留白上限（px）：大纸下防止留白吞掉正文。 */
export const GUTTER_MAX = 56;

/** 横排探测行数时预留的内衬（px）；仅用于行数探测，实际版心内衬恒为 0。 */
export const CONTENT_PADDING = 10;

/** 外框粗线宽（px）：外框比界栏线粗，是信笺的惯例。 */
export const FRAME_WIDTH = 4;

/** 双线外框：粗线与细线之间的空隙（px，比旧版 3 略大）。 */
export const FRAME_GAP = 6;

/**
 * 双线外框：内侧细线宽（px）。
 *
 * 取 2 与 RULE_WIDTH 同宽：双线主题里「外粗框 4 / 内细框 2 / 界栏 2」
 * 构成两级层次（粗框 + 同宽细线）。旧值 1px 时内细框比界栏细一半，
 * 同一张纸上出现 4 / 2 / 1 三种粗细，肉眼就是「部分线粗、部分线细」。
 *
 * 必须取整数：浏览器在 DPR=1 下会把 1.5px border 舍入成 1px，
 * 而几何内核若仍按 1.5px 算版心，就会出现 0.5px 错位、
 * 界栏末线与内细框分离，视觉上多出一条线。
 */
export const FRAME_INNER = 2;

/** 单线外框历史带宽（px），保留兼容旧调用方；fitSheet 不再使用。 */
export const FRAME_BAND_SINGLE = 4;

/** 双线外框带宽（px）：外粗框 4 + 间隙 6 + 内细框 2。 */
export const FRAME_BAND_DOUBLE = 12;

/**
 * 内部行线 / 列线宽（px）。
 *
 * 取 2 而不是 1.5：浏览器把 1.5px 的渐变带舍入成 1 或 2 个设备像素，
 * 同一张纸上会出现粗细混排（实测 15 条线里 7 条 1px、8 条 2px）。
 * 2px 在 DPR=1 下稳定占满 2 个设备像素，在 DPR=2 下占 4 个，都是整数倍，
 * 因此任何缩放档位下粗细都一致，观感也比 1.5 略粗、更像印刷信笺。
 */
export const RULE_WIDTH = 2;

/**
 * 历史默认框带宽（px），保留兼容旧调用方；fitSheet 不再直接使用。
 * 实际框带按框型由 FRAME_WIDTH / FRAME_GAP / FRAME_INNER 推导：
 * 单线 = 4（外粗框内缘），双线 = 12（外粗框 4 + 间隙 6 + 内细框 2）。
 */
export const FRAME_BAND = 12;

/**
 * 框内缘到纸边的额外偏移（px，不含 gutter）。
 * 版心 = 纸尺寸 − 2×(gutter + frameBandFor(frame))，即框内缘之间的空间；
 * 格距 = 版心 / 格数，于是首格 / 末格 / 中间格严格相等。
 * 单线 = 4；双线 = 4 + 6 + 2 = 12，与 CSS 的 ::after inset / border 完全对齐。
 */
export function frameBandFor(frame: FrameStyle): number {
  if (frame === 'none') return 0;
  return frame === 'double' ? FRAME_WIDTH + FRAME_GAP + FRAME_INNER : FRAME_WIDTH;
}

/** 正文字号（px），与 tokens.css 的三档一致。 */
export const LETTER_FONT_SIZE_PX = { sm: 17, md: 19, lg: 22 } as const;

/**
 * 基准纸高（px）。
 *
 * 用户指定的目标字数（横排 19/17/14、竖排 28/25/22）是在「正常窗口 100%
 * 缩放」下测出来的，对应的纸高就是基准纸高。密度反推以它为锚：
 * 纸高 = BASE_HEIGHT 时，`floor(版心跨度 / 字格目标边长)` 必须恰好等于目标表；
 * 纸高变大则格数按同一密度自然变多，字距比恒定。
 */
export const BASE_HEIGHT = 738;

/**
 * 基准纸高下的目标每行 / 每列字数。
 *
 * **不再作为 fitSheet 的输入**，而是密度反推的回归基准：
 * 基准纸高 + 基准字号下，`floor(版心跨度 / 字格目标边长)` 必须恰好得到
 * 这些数字。保留此表是为了让「基准观感」可被测试冻结——
 * 一旦 CELL_RATIO / MIN_GAP_RATIO / 框线口径被改动，测试会立刻发现观感漂移。
 */
export const TARGET_PER_LINE: Readonly<Record<LetterLayout, Readonly<Record<number, number>>>> = {
  horizontal: { 17: 19, 19: 17, 22: 14 },
  vertical: { 17: 28, 19: 25, 22: 22 },
};

/** 竖排列数：8 列疏朗 / 10 列细密。 */
export type ColumnCount = 8 | 10;

/** 一张信纸的完整规格。 */
export interface Sheet {
  /** 纸面宽（px）：只由目标高度决定 */
  width: number;
  /** 纸面高（px）：只由目标高度决定 */
  height: number;
  /** 行距（横排）或列宽（竖排），px；精确等分，允许非整数 */
  pitch: number;
  /** 行数（横排）或列数（竖排） */
  lines: number;
  /** 每行（横排）或每列（竖排）能写多少字 */
  perLine: number;
  /** 正文字号（px）：用户选择的字号档位，不随纸面尺寸变化 */
  fontSize: number;
  /** 正方形字格目标边长（px），基于字号与实测 advance */
  cellSize: number;
  /** 字距补偿（px）= charStep − charAdvance；横排竖排统一，渲染层加到 letter-spacing */
  letterSpacing: number;
  /** 首字在字格内的居中偏移（px）= (charStep − charAdvance)/2 */
  cellLead: number;
  /** 版心边缘到首字格的留白（px），首末字不贴框线 */
  edgePad: number;
  /** 正文区宽度（px）：版心跨度 Aw，等于框内缘之间的空间（.editor 尺寸） */
  inkWidth: number;
  /** 正文区高度（px）：版心跨度 Ah，填满框内缘（.editor 尺寸） */
  inkHeight: number;
  /**
   * 版心相对框内缘的居中偏移（px，沿书写轴的垂直方向）。
   *
   * pitch 量化到 4 的倍数后，行数 × pitch 一定小于框内缘跨度，
   * 差额 = 2 × contentOffset。若把差额全留在底部，末行就比别的行高；
   * 若只居中正文不移动界栏，文字又与界栏错开。
   * 因此这个偏移必须同时作用于「正文」与「界栏」，两者才始终对齐。
   */
  contentOffset: number;
  /**
   * 书写轴有效跨度（px）：.grid 的宽度（横排）/ 高度（竖排）。
   *
   * ═══ 改由 inkWidth / inkHeight 承担（2026-12-14 实测修正）═══
   * 旧口径令 textSpan = 版心跨度，比真实内容宽多出 letterSpacing + cellLead
   * （Edge 实测 N=17 / 19px / ls=6.833：内容宽 439.17，版心 448，旧值 454.83）。
   * 下游只有 LetterComposer 用它作 GridEditor 的 inkWidth，于是 .grid 比版心
   * 宽出一个字距，caretBoxOf 的 advance 基准也随之偏大。
   *
   * 新口径 = 真实内容宽：(perLine − 1)×charStep + charAdvance + 2×letterSpacing。
   * 末字之后没有 letter-spacing，所以是 (N−1)×step + advance 而不是 N×step。
   * charAdvance 不在 Sheet 里，故由 charStep 与 letterSpacing 反推。
   */
  textSpan: number;
  /** 正方形字格边长 / 每字沿书写方向的步进，px */
  charStep: number;
  /** 纸边到框线的距离（上），px；恒等于 gutter */
  frameInsetTop: number;
  /** 纸边到框线的距离（下），px；恒等于 gutter */
  frameInsetBottom: number;
  /** 纸边到框线的距离（左），px；恒等于 gutter */
  frameInsetLeft: number;
  /** 纸边到框线的距离（右），px；恒等于 gutter */
  frameInsetRight: number;
  /** 框内缘到纸边的额外偏移（px）：单线 4 / 双线 12 / 无框 0，版心据此等分 */
  frameBand: number;
  /** 内框线内缘到版心的内衬（px）；恒为 0，保证界栏网格原点贴住框内缘 */
  contentPadding: number;
  /** 四边留白（px），L/T/R/B 相同 */
  gutter: number;
  /** 竖排列数；横排忽略，保留传入值 */
  cols: ColumnCount;
  /** 竖排字间距（px）= max(0, charStep − charAdvance)，兼容旧字段；横排恒为 0 */
  verticalLetterSpacing: number;
}

/** 纸面尺寸（仅宽高，用于布局）。 */
export interface PaperSize {
  width: number;
  height: number;
}

/**
 * 纸高下限（px）：一张信笺「还能写字」的最小物理尺寸。
 *
 * ═══ 为什么不能跟着槽位一起缩 ═══
 * 旧策略把下限压到 240，想让「浏览器缩放时纸张物理尺寸不变」。但槽位
 * 高度 = 滚动容器可视高 − 顶栏 − 页标题 − 工具栏 − 翻页器，这些装饰都是
 * 固定 CSS 像素。浏览器放大到 250% 时容器只剩 432×280，装饰把高度吃光、
 * 槽位归零，纸张退到兜底值（360）比槽位还高 → 溢出被裁、翻页器与侧栏
 * 压在纸上，整页「被挤压成一张变形的纸」。实测：
 *   100% 1440×900 → 槽位 684 → 纸 484×684、每行 15 字
 *   150%  960×600 → 槽位 142 → 纸 170×240、每行 4 字
 *   250%  432×280 → 槽位   0 → 纸 255×360（兜底值，与槽位无关）
 *
 * 参考站点的做法相反：放大时纸不缩小，由滚动容器出现纵向滚动。
 * 因此这里把下限抬到「19px 正文仍然排得下 9 字 / 10 行」的可读尺寸，
 * 槽位不够时由纸张撑开滚动容器高度、让容器滚动，而不是把纸压扁。
 *
 * 取 400 而不是更大：1280×720 笔记本窗口扣除顶栏、标题、工具栏、翻页器后
 * 剩余约 457，在 400 之上，仍然「一屏一页」、不出现滚动条；
 * 再大就会让常见的 720p 屏也滚动，属于过度修正。
 */
export const MIN_HEIGHT = 400;

/**
 * 纸高上限（px）：一张信笺的物理上限。
 *
 * 不设上限时，纸高完全跟随槽位，2K / 4K 屏上纸张会变成一整面墙，
 * 字号却还是 19px，字距被拉到 20px 以上——正是「间距很大却排不下字」。
 * 取基准纸高的 1.5 倍：大屏上仍是一张「信笺」而不是一面墙，
 * 超出的空间留在纸外，符合真实信纸的观感。
 *
 * 浏览器放大后也用它兜底：此时高度装不下、改用列宽定纸，若不加这条上限，
 * 宽屏（150% 时列宽 896）会把纸撑到 1267 高——比一屏还高两倍。
 */
export const MAX_HEIGHT = Math.round(BASE_HEIGHT * 1.5);

/**
 * 纸张宽度上限（px，可选）。
 *
 * 横排时纸张宽度由高度按 1/√2 派生，若窗口很宽很高、纸高被顶到
 * MAX_HEIGHT，纸宽 = 1107×0.707 ≈ 783，在 1280 宽窗口里仍能放下；
 * 但更极端的超宽屏 + 高窗口组合会让纸宽超过可用列宽。
 * 这里不引入宽度上限，保持「纸张只由高度决定」这条铁律——
 * 一旦引入宽度约束就会出现「宽度反推高度」的循环依赖，行数不再整除。
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 格距量化：4 的倍数（就近），且至少 4px。用于行数探测。 */
function q4(value: number): number {
  return Math.max(PITCH_QUANTUM, Math.round(value / PITCH_QUANTUM) * PITCH_QUANTUM);
}

/**
 * 格距量化：4 的倍数（向下），且至少 4px。
 *
 * 用于「版心 ÷ 格数」得到的实际格距。必须向下取：就近或向上可能让
 * 格数 × 格距 超过版心，末行 / 末列被挤出框线（实测 19px 单线
 * 就近取到 40，16 行 × 40 = 640 > 版心 614，多出 26px）。
 * 向下取只会多留纸边空白，格数不变，每页字数与分页完全不动。
 */
function q4Floor(value: number): number {
  return Math.max(PITCH_QUANTUM, Math.floor(value / PITCH_QUANTUM) * PITCH_QUANTUM);
}

/**
 * 按目标高度生成一张信纸。
 *
 * 纸面宽高只由 targetHeight 决定，字号 / 字体 / 版式 / 列数 / 框型零影响。
 * 纸高被钳制在 [MIN_HEIGHT, MAX_HEIGHT]：既保证小槽位仍有可写的纸，
 * 又保证大槽位下纸仍是一张「信笺」而不是一整面墙。
 * 界栏：横排行距精确等分 Ah、竖排列宽精确等分 Aw（首末格与中间格等距）。
 * 字格：正方形，边长 charStep = (版心跨度 + charAdvance)/(格数+1)，
 *       格数由「版心跨度 / 字格目标边长」密度反推，字在格中居中，
 *       光标完整覆盖一个字格。
 *
 * @param targetHeight 期望纸高（由可用空间决定），会被钳制到合理区间
 * @param fontSize 正文字号
 * @param layout 版式
 * @param charAdvance 一个汉字沿书写方向的实测步进（决定字格边长硬下界）
 * @param cols 竖排列数（8 或 10），横排忽略
 * @param frame 外框型，决定版心边界（框内缘）位置；版心 = 框内缘之间的空间
 */
export function fitSheet(
  targetHeight: number,
  fontSize: number,
  layout: LetterLayout = 'horizontal',
  charAdvance = fontSize,
  cols: ColumnCount = 8,
  frame: FrameStyle = 'single',
  gapRatio = DEFAULT_GAP_RATIO,
): Sheet {
  const height = clamp(Math.round(targetHeight), MIN_HEIGHT, MAX_HEIGHT);
  const width = Math.round(height * PAPER_ASPECT);
  const gutter = clamp(Math.round(height * GUTTER_RATIO), GUTTER_MIN, GUTTER_MAX);
  // 版心边界取框内缘：单线在 gutter+4，双线在 gutter+12。
  // 界栏从框内缘起铺满整个版心，格距 = 版心 / 格数，于是首末格与中间格相等。
  const frameBand = frameBandFor(frame);
  const columnCount: ColumnCount = cols === 10 ? 10 : 8;

  /*
   * 版心内衬恒为 0：界栏第一条线落在「背景原点 + pitch」，
   * 只有背景原点与框内缘重合，首格才等于中间格距。视图层用
   * --rule-axis-start 完成这段补偿，几何内核不再输出正内衬。
   *
   * ═══ 为什么 pitch 必须取整 ═══
   * 界栏是 repeating-linear-gradient，线宽由 --rule-width 给出（当前 2px）。
   * 若 pitch 是小数（如 38.375），第 k 条线的设备像素起点 = k×pitch，
   * 落点逐条漂移：有的线跨 1px、有的跨 2px，肉眼就是「部分线粗、部分线细」。
   * 实测 15 条线里 7 条 1px、8 条 2px，差别清晰可见。
   * 取整后每条线起点都是整数像素，全部落在同一组像素上，粗细完全一致。
   * 代价是版心少掉 (行数 × 小数部分) < 行数 px 的高度，留在纸边空白，
   * 肉眼不可辨；行数、每行字数、界栏与文字的对应关系都不变。
   */
  const contentPadding = 0;
  let Aw = 0;
  let Ah = 0;
  let pitch = 0;
  let lines = 0;

  if (layout === 'vertical') {
    // 内衬为 0：界栏网格原点由视图层的 --rule-axis-start 补到框内缘。
    const rawAw = width - 2 * (gutter + frameBand);
    /*
     * 列宽量化到 PITCH_QUANTUM 的倍数（见下方「为什么 pitch 必须是 4 的倍数」）：
     * 量化后版心宽度改为 列数 × 列宽，余量（< 列数 × 4 px）留在纸边空白里。
     */
    /*
     * ═══ 精确等分，不做任何量化 ═══
     *
     * 列宽 = 框内缘跨度 / 列数，版心 = 列数 × 列宽 = 框内缘跨度，
     * 余量恒为 0。这样：
     *   · 每一列宽度严格相等（含最左 / 最右列）
     *   · 界栏第 k 条线落在 k×pitch，正好是第 k 列与第 k+1 列的分界
     *   · 首列左边界 = 框内缘，末列右边界 = 框内缘，两侧不留残缝
     *
     * 早期版本把列宽量化到 4 的倍数（为了让界栏在 DPR 1.25 下落整数设备像素），
     * 但量化后 列数 × 列宽 < 跨度，余量无论怎么放都会让最外那一列
     * 与框线之间多出一段无界栏的空白——用户看到的「有的紧贴边、
     * 有的不居中但也不贴边」正是它。等分优先于像素对齐。
     */
    pitch = rawAw / columnCount;
    Aw = rawAw;
    Ah = height - 2 * (gutter + frameBand);
    lines = columnCount;
  } else {
    // 行数仍用量化行距探测（预留固定内衬仅为探测行数），但版心内衬为 0。
    const p0 = q4(Math.max(16, Math.round(fontSize * LINE_HEIGHT_RATIO)));
    const rawAh = height - 2 * (gutter + frameBand);
    lines = Math.max(1, Math.floor((rawAh - 2 * CONTENT_PADDING) / p0));
    /*
     * ═══ 精确等分，不做任何量化 ═══
     *
     * 行距 = 框内缘跨度 / 行数，版心 = 行数 × 行距 = 框内缘跨度，余量恒为 0。
     * 因此：
     *   · 每一行高度严格相等（含首行与末行）
     *   · 界栏第 k 条线落在 k×pitch，正好是第 k 行与第 k+1 行的分界
     *   · 首行上边界 = 框内缘，末行下边界 = 框内缘，两侧不留残缝
     *
     * 早期版本把行距量化到 4 的倍数（为了让界栏在 DPR 1.25 / 1.75 下
     * 落在整数设备像素上），但量化后 行数 × 行距 < 跨度，余量无论
     * 放在底部、居中还是起点，都会让末行与框线之间多出一段空白，
     * 表现为「最后一行比别的行高」。等分优先于像素对齐。
     */
    pitch = rawAh / lines;
    Ah = rawAh;
    Aw = width - 2 * (gutter + frameBand);
  }

  /*
   * 正方形字格：格数由「版心跨度 / 字格目标边长」反推（密度驱动）；
   * 字格步长由「版心跨度 + 实测 advance」反推，使 N 个字连同首字偏移
   * 恰好铺满版心跨度。
   *
   * ═══ 三个实测问题的统一修复 ═══
   * 1) 底部多出一个字格空白：视图层 .row 是 border-box，首字偏移写在
   *    padding 里会挤占内容区。旧公式 charStep = 跨度/N 让 N×charStep
   *    正好占满跨度，padding 再挤掉一个 cellLead，浏览器只能排下 N−1 字；
   *    末字被挤到下一行/列，当前列底部空出一整格。
   *    新公式让 N×charStep + 2×cellLead = 跨度，内容区刚好放下 N 个字。
   * 2) 非系统字体光标错位：charStep ≥ charAdvance 恒成立（由 feasible 保证），
   *    letterSpacing 不会被迫 clamp 到 0，文字真实步进与光标假设完全一致。
   * 3) 大字面「留白很大却放不下字」：格数不再写死，由版心跨度反推，
   *    多出来的空间全部转成「多排一个字」而不是拉大字距。
   */
  const minGap = Math.max(2, Math.round(fontSize * MIN_GAP_RATIO));
  /*
   * 字距：用户可调，但不是直接写像素，而是「期望的字间空隙 / 字号」。
   *
   * 为什么用比例而不是像素：字距要随字号一起缩放，否则换字号后观感全变。
   * 为什么下限取 MIN_GAP_RATIO：这是「任何字体的 ink 都不相接」的物理下界，
   * 比它更小的请求一律抬到这个值——**这就是「调字距不会重叠」的保证**。
   * gapRatio = DEFAULT_GAP_RATIO（= MIN_GAP_RATIO）时，wantedGap 与 minGap
   * 相等、wantedCell 与旧 cellSize 相等，因此基准观感与旧版逐像素一致。
   */
  const wantedGap = Math.max(minGap, Math.round(fontSize * gapRatio));
  // 用户期望的字格边长：字宽 + 期望空隙，同时不低于 1.35em 的下限。
  const wantedCell = Math.max(Math.round(fontSize * CELL_RATIO), Math.round(charAdvance) + wantedGap);
  const cellSize = wantedCell;

  // 沿书写轴的版心跨度（未扣边缘留白）：横排 Aw，竖排 Ah。
  const rawAxisSpan = layout === 'vertical' ? Ah : Aw;

  /*
   * 格数：由「用户期望的字格边长」反推，再用防重叠硬上限兜住。
   *
   * 旧实现只用固定的 cellSize（= 1.35em），用户无法调字距。
   * 现在 wantedCell 随 gapRatio 变化：字距调大 → 期望格子变大 → 格数变少 →
   * 摊回去后实际步进变大，「多出来的空间」按用户意图变成字距，
   * 而不是像旧版那样一律变成「多排一个字」。
   *
   * 两条约束缺一不可：
   *   wantedCell 决定密度（用户意图）
   *   feasible   决定不重叠（物理下界，charStep ≥ advance 恒成立）
   */
  const geometric = Math.max(1, Math.floor(rawAxisSpan / wantedCell));
  // 硬上限：版心至少要放得下 N 个自然字宽 + 安全余量，否则 charStep < advance，
  // 文字按 advance 步进、光标按 charStep 定位，越往后越错位。
  const feasible = Math.max(1, Math.floor((rawAxisSpan - SAFE_SLACK) / charAdvance));
  const perLine = Math.min(geometric, feasible);

  /*
   * ═══ 字格步进与首字偏移（对称 + 抗舍入双约束）═══
   *
   * 设安全余量 SAFE_SLACK（px），令
   *   charStep = (跨度 + advance − SAFE_SLACK) / (N + 1)
   *   L        = charStep − advance
   *   cellLead = L + SAFE_SLACK / 2
   * 则左右（横排）/ 上下（竖排）间隙严格相等：
   *   左 = cellLead                         = (跨度 − (N−1)·step − advance)/2 + SAFE_SLACK
   *   右 = 跨度 − cellLead − (N−1)·step − advance = 同上
   * 且内容总宽 = cellLead + N·step = 跨度 − SAFE_SLACK，恒留 1px 余量。
   *
   * ═══ 为什么必须留这 1px ═══
   * 旧实现取 cellLead = L（整个字距）时内容总宽恰好 = 跨度，余量为 0。
   * 浏览器按亚像素排版，letter-spacing 会做舍入（实测 DPR=1.25 下每字
   * 累积 +0.02px），末字因此溢出 .row（overflow:hidden 之外），浏览器就在
   * 同一个 .row 里折出新的一列——表现为两列字叠在一起、笔画糊成一团。
   * 这正是「朱雀仿宋中号 / 霞鹜文楷小号仍有字符重叠」的根因：
   * 不是字距不够，而是内容区零余量导致整行折列。
   *
   * ═══ 为什么不再取 L/2 ═══
   * L/2 时实测左 = L/2、右 = 3L/2，比例恒为 1:3（N=17 时左 3.75 / 右 11.25）。
   * 这就是用户反馈的「左间距比右间距小，小号尤其明显」。
   */
  const charStep = (rawAxisSpan + charAdvance - SAFE_SLACK) / (perLine + 1);
  const letterSpacing = Math.max(0, charStep - charAdvance);
  const cellLead = letterSpacing + SAFE_SLACK / 2;
  /*
   * edgePad 恒为 0：首末留白已由 cellLead（半字距）在首格内承担。
   * 旧实现另外把 edgePad 写进 .editor 的 padding，等于把留白算了两遍：
   * 版心被扣掉 2×edgePad，能排的字少一个，而框内缘到首字之间又多出一段
   * 纯 padding 的空白——这正是「留白很大却放不下一个字」的直接成因之一。
   */
  const edgePad = 0;

  /*
   * ═══ 书写轴真实内容宽（Edge 实测口径）═══
   *
   * 末字之后没有 letter-spacing，所以 N 个字的内容宽是
   *   (N − 1) × charStep + charAdvance + 2 × letterSpacing
   * 而不是 N × charStep + 2 × cellLead。两者相差约一个字距；
   * 实测 N=17 / 19px / ls=6.833：内容 439.17，后者 454.83。
   *
   * charAdvance 不在入参里保留，用 charStep − letterSpacing 反推。
   * letterSpacing 已被 clamp 到 ≥ 0：高 advance 字体在目标字数下
   * charStep < advance 时 letterSpacing = 0，此时内容宽即 N×charStep，
   * 与浏览器按 advance 步进的真实结果一致。
   */
  const textSpan = (perLine - 1) * charStep + (charStep - letterSpacing) + 2 * letterSpacing;

  /*
   * ═══ 版心居中偏移 ═══
   *
   * pitch 量化到 4 的倍数后，格数 × pitch 一定小于框内缘跨度
   * （H=738 / 19px：15 × 44 = 660，框内缘跨度 665，余 5px）。
   * 这 5px 必须**均分到书写轴两端**，理由有两条，缺一不可：
   *
   * 1) 全放末尾 → 末行下方多 5px，比中间行（下方只有 2px 界栏线）高 7px。
   *    用户实测「最后一行 1.5cm、其他 1.3cm」正是它。
   * 2) 全放起点 → 首行上方多 5px，视觉上首行「悬空」，同样不均匀。
   * 折半后每端 2.5px，与中间行下方的 2px 界栏线只差 0.5px，肉眼不可辨。
   *
   * 关键：视图层的 .paper 必须同样居中（justify-content: center），
   * 否则正文与界栏会朝相反方向偏移，列 / 行整体错开。
   */
  /*
   * 版心恒等于框内缘跨度（精确等分，无余量），因此不需要任何居中偏移。
   * 字段保留是为了视图层的变量契约稳定；值恒为 0。
   */
  const contentOffset = 0;

  const base = {
    width,
    height,
    fontSize,
    cellSize,
    charStep,
    letterSpacing,
    cellLead,
    edgePad,
    contentOffset,
    frameInsetTop: gutter,
    frameInsetBottom: gutter,
    frameInsetLeft: gutter,
    frameInsetRight: gutter,
    frameBand,
    contentPadding,
    gutter,
    cols: columnCount,
  };

  if (layout === 'vertical') {
    // 竖排：.editor 填满框内缘 Aw × Ah（inkWidth/inkHeight），自身用 edgePad
    // 作上下内边距；.grid 书写轴高度取 textSpan = .editor 内容区高度。
    // 这样 .grid 恰好填满内容区，不再溢出被裁，也不再有双重 edgePad 空白。
    return {
      ...base,
      pitch,
      lines,
      perLine,
      inkWidth: columnCount * pitch,
      inkHeight: Ah,
      textSpan,
      charStep,
      // 兼容旧字段：竖排字距 = 新字距补偿（非负值，由 advance 约束）
      verticalLetterSpacing: Math.max(0, letterSpacing),
    };
  }

  // 横排：.editor 填满框内缘 Aw × Ah，左右内边距 edgePad；
  // .grid 书写轴宽度取 textSpan = .editor 内容区宽度。
  return {
    ...base,
    pitch,
    lines,
    perLine,
    inkWidth: Aw,
    inkHeight: Ah,
    textSpan,
    charStep,
    verticalLetterSpacing: 0,
  };
}

/**
 * 界栏背景总长（px）：只画 N−1 条内部界栏线，末边界交给框线。
 *
 * repeating-linear-gradient 的第 k 条线落在 [k×pitch − W, k×pitch]（k 从 1 起）。
 * 旧版 extent = N×pitch + 1 会画出第 N 条线，它正好落在版心末端（框内缘），
 * 与外框内缘 / 双线内框紧贴，视觉上表现为横排底边、竖排左边框「多一条线」。
 * 改为 extent = (N−1)×pitch + W：第 N−1 条线完整画出，第 N 条线起点
 * N×pitch − W 超出 extent 而不会绘制；末格宽度仍为 pitch（框线即末边界），
 * 首格 / 中间格 / 末格依旧严格相等。
 */
export function ruleExtentOf(sheet: Sheet): number {
  const count = Math.max(1, sheet.lines);
  /*
   * ═══ extent = N×pitch − 线宽：让末线到框线的距离也等于 pitch ═══
   *
   * repeating-linear-gradient 的第 k 条线占 [k×pitch − W, k×pitch]。
   * 要满足两个条件：
   *   1) 第 N−1 条线完整画出  →  extent ≥ (N−1)×pitch
   *   2) 第 N 条线不画（它会紧贴框线，让框看起来变粗）
   *                          →  extent ≤ N×pitch − W
   *
   * 旧实现取 (N−1)×pitch + W，即上界少减了 2W：第 N−1 条线被多画了
   * 2×W 宽，它到框内缘的距离变成 pitch − 2W（实测 39.06 − 2 = 37.06），
   * 比正常行距少 2px。视觉上就是「最后一行与框线紧贴、边框变粗」。
   *
   * 取上界 N×pitch − W 后：第 N−1 条线到框内缘恰好 = pitch，
   * 末行与中间行严格等高；第 N 条线起点正好落在 extent 上，不绘制。
   */
  return count * sheet.pitch - RULE_WIDTH;
}

/* ═══════════════════════════════════════════════════════════════════
 * 自由稿格（写作视图专用）
 * ═══════════════════════════════════════════════════════════════════
 *
 * ═══ 为什么写作视图不能再用 fitSheet ═══
 * fitSheet 是「纸张」的几何：纸高由槽位决定 → 行数由纸高决定 →
 * 纸宽由 1/√2 比例派生 → 每行字数由纸宽决定。这条链的前提是
 * 「一屏一页、装不下就翻页」。
 *
 * 窗口化之后窗口可以被拖动、缩放，纸高随窗口高度变 → 行数变 →
 * 每行字数也跟着变。用户把窗口拉宽，稿子却在换行位置全部重排；
 * 写第 3 页时看不见第 1 页。写作是「打字」，需要的是一条不限长的
 * 连续文流，而不是一张会给收信人看的纸。
 *
 * ═══ 新口径：只由「可用宽度」推每行字数，行数不设上限 ═══
 *   可写字数 N = min( floor((跨度 − 安全余量) / advance),   ← 不重叠硬上限
 *                    floor(跨度 / 字格目标边长) )           ← 用户期望密度
 *   charStep   = (跨度 + advance − SAFE_SLACK) / (N + 1)     ← 与 fitSheet 同式
 *   cellLead   = letterSpacing + SAFE_SLACK / 2
 *
 * 复刻 fitSheet 的两条关键性质，保证「格纹 / 光标 / 文字」三者对齐：
 *   1) 首末留白严格对称（旧公式是 1:3，cellLead 必须含 SAFE_SLACK/2）；
 *   2) charStep ≥ advance 恒成立（`feasible` 分支兜住），否则按 advance
 *      步进排字、按 charStep 画光标，越往右越错位。
 *
 * ═══ 行数为什么取 1 而不是真实值 ═══
 * Sheet.lines 的语义是「一页几行」，写作视图没有页的概念；但视图层
 * 与翻页器都读它，取 1 会让「共 1 页」这类推导失真。因此稿格模式下
 * 视图层**不应再读 lines / inkHeight 决定纸张尺寸**，而是取
 * textSpan 作书写轴宽度、让容器高度自行由内容撑开（见 step 2）。
 * 这里给出 lines = 1 只为让 Sheet 结构保持合法，不参与任何布局计算。
 *
 * ═══ 竖排 ═══
 * 书写轴变成纵向：跨度 = 可用高度，N = 每列字数，pitch = 列宽。
 * 列宽按「字格目标边长」给，用户选 8 / 10 列时以该列数为准（列数是
 * 视觉密度选项，写的时候也要能看见），因此这里不按跨度反推列数。
 *
 * @param span 可用跨度（横排 = 可用宽度，竖排 = 可用高度），px
 * @param fontSize 正文字号
 * @param layout 版式
 * @param charAdvance 一个汉字的实测步进
 * @param cols 竖排列数（8 / 10），横排忽略
 * @param gapRatio 字距比例（相对字号）
 */
export function fitFreeSheet(
  span: number,
  fontSize: number,
  layout: LetterLayout = 'horizontal',
  charAdvance = fontSize,
  cols: ColumnCount = 8,
  gapRatio = DEFAULT_GAP_RATIO,
): Sheet {
  const gutter = 0;
  const frameBand = 0;
  const columnCount: ColumnCount = cols === 10 ? 10 : 8;
  const safeSpan = Math.max(1, span);

  /*
   * 列宽：竖排取「字格目标边长」，与横排行距同源（LINE_HEIGHT_RATIO），
   * 这样横竖排的字格密度一致，切换版式不会一格疏一格密。
   * 至少留出 advance，否则字会压到相邻列上。
   */
  const pitch =
    layout === 'vertical'
      ? Math.max(Math.ceil(charAdvance), q4(Math.max(16, Math.round(fontSize * LINE_HEIGHT_RATIO))))
      : q4(Math.max(16, Math.round(fontSize * LINE_HEIGHT_RATIO)));

  /*
   * 字格目标边长与 fitSheet 同式：字号 1.35 倍与「实测字宽 + 期望字距」
   * 取大。用户调大字号后格数自然变少，不必另设规则。
   */
  const minGap = Math.max(2, Math.round(fontSize * MIN_GAP_RATIO));
  const wantedGap = Math.max(minGap, Math.round(fontSize * gapRatio));
  const wantedCell = Math.max(
    Math.round(fontSize * CELL_RATIO),
    Math.round(charAdvance) + wantedGap,
  );

  /*
   * 两个上限缺一不可，与 fitSheet 完全同义：
   *   geometric = 用户期望密度能排几个字
   *   feasible  = 版心至少放得下 N 个自然字宽 + 安全余量
   * 取小值后 charStep 一定 ≥ advance，文字步进与光标定位同源。
   */
  const geometric = Math.max(1, Math.floor(safeSpan / wantedCell));
  const feasible = Math.max(1, Math.floor((safeSpan - SAFE_SLACK) / charAdvance));
  const perLine = Math.min(geometric, feasible);

  /*
   * 与 fitSheet 同式：(N+1)×charStep = 跨度 + advance − 安全余量。
   * 展开后首端留白与末端留白严格相等，且内容总宽恒留 SAFE_SLACK。
   */
  const charStep = (safeSpan + charAdvance - SAFE_SLACK) / (perLine + 1);
  const letterSpacing = Math.max(0, charStep - charAdvance);
  const cellLead = letterSpacing + SAFE_SLACK / 2;
  // 与 fitSheet 同一口径：末字之后没有 letter-spacing，内容宽是
  // (N−1)×step + advance + 2×letterSpacing，不是 N×step + 2×cellLead。
  const textSpan = (perLine - 1) * charStep + charAdvance + 2 * letterSpacing;

  /*
   * 交叉轴：横排是行高（= pitch），竖排是字在列内的水平步进（= charStep）。
   * 稿格没有框线，ink 尺寸就是「内容可写范围」，视图层据此画格纹：
   *   横排 inkWidth = 可用宽度，格纹横向步长 = charStep
   *   竖排 inkHeight = 可用高度，格纹纵向步长 = charStep
   * lines 固定 1（见上方说明），不能被视图层当真。
   */
  const inkWidth = layout === 'vertical' ? columnCount * pitch : safeSpan;
  const inkHeight = layout === 'vertical' ? safeSpan : pitch;

  return {
    width: layout === 'vertical' ? inkWidth : safeSpan,
    height: layout === 'vertical' ? safeSpan : inkHeight,
    pitch,
    lines: 1,
    perLine,
    fontSize,
    cellSize: wantedCell,
    charStep,
    letterSpacing,
    cellLead,
    edgePad: 0,
    contentOffset: 0,
    frameInsetTop: 0,
    frameInsetBottom: 0,
    frameInsetLeft: 0,
    frameInsetRight: 0,
    frameBand,
    contentPadding: 0,
    gutter,
    cols: columnCount,
    inkWidth,
    inkHeight,
    textSpan,
    verticalLetterSpacing: layout === 'vertical' ? Math.max(0, letterSpacing) : 0,
  };
}

/** 从 Sheet 取出纯尺寸。 */
export function sizeOf(sheet: Sheet): PaperSize {
  return { width: sheet.width, height: sheet.height };
}

/** 单页可写的行数与字数：正文网格不扣除标题。 */
export function textGrid(sheet: Sheet): { lines: number; capacity: number } {
  const lines = Math.max(1, sheet.lines);
  return { lines, capacity: lines * sheet.perLine };
}
