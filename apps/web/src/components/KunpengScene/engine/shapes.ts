/**
 * 形体：手绘贝塞尔路径 + 静态采样 + 解析变形。
 *
 * ══════════════════════════════════════════════════════════════
 * 为什么形状要「画」而不是「算」
 * ══════════════════════════════════════════════════════════════
 *
 * 数学函数只能生成对称、光滑、可微的形状，而动物轮廓恰恰是非对称的、
 * 有转折的、有「不像任何几何体」的局部特征（鲸的深下颌、鹰的钩喙与飞羽）。
 * 所以轮廓是手写的贝塞尔路径 —— 也就是「画」出来的。
 *
 * ══════════════════════════════════════════════════════════════
 * 为什么动画不能每帧重新采样（卡顿的三个根因）
 * ══════════════════════════════════════════════════════════════
 *
 * 早期版本每帧都做「解析路径 → 抖动网格采样 → 8 方向射线求深度」，
 * 一次要几万次 `insideShape` 调用。这带来三个叠加的卡顿源：
 *
 * 1. **每帧 `normalizeShape()`**：包围盒随摆动变化，缩放系数每帧不同，
 *    整只动物会跟着「呼吸式缩放」，看起来像在抖。
 * 2. **姿态量化 24 档**：`wave` 每帧只增加 0.027 弧度，而量化步长是
 *    0.0417 弧度 —— 也就是说 1~2 帧才更新一次，这就是真正的跳帧。
 * 3. **每帧重算几万次命中测试**：帧率被拖到 20~30，掉帧肉眼可见。
 *
 * 现在的做法：
 * - 形状**只采样一次**（静止姿态），存成带变形权重的静态点云；
 * - 每帧只做**解析变形**：波形位移、尾鳍旋转、振翅旋转，全部是
 *   预计算三角项 + 每帧一次 `sin/cos`，O(n) 纯算术；
 * - 零量化、零重采样，因此每一帧都不同且连续。
 *
 * ══════════════════════════════════════════════════════════════
 * 路径约定
 * ══════════════════════════════════════════════════════════════
 *
 * - 坐标系是 0..1000 的正方形，采样后统一归一化到 0..1；
 * - 鲸头朝左、鹰头朝右，两者都是各自的前进方向，
 *   因此整段动画不需要任何镜像翻转。
 */

/** 一个点。 */
export interface Point {
  x: number;
  y: number;
}

/** 闭合多边形。 */
export type Polygon = readonly Point[];

/** 形体 = 若干多边形的并集。 */
export type Shape = readonly Polygon[];

/** 部件编号：决定该点跟随哪种变形。 */
export const PART = {
  /** 躯体：跟随身体行波。 */
  BODY: 0,
  /** 尾：行波 + 绕尾柄旋转。 */
  TAIL: 1,
  /** 近侧肢体（胸鳍 / 上翼）：绕肩旋转。 */
  LIMB_A: 2,
  /** 远侧肢体（胸鳍 / 下翼）：绕肩反向旋转。 */
  LIMB_B: 3,
  /** 背鳍 / 头颈：跟随较弱的行波或不跟随。 */
  CREST: 4,
} as const;

export type PartId = (typeof PART)[keyof typeof PART];

/* ══════════════════════════════════════════════════════════════
 * 鲸：头朝左，宽高比约 2.2:1
 * ══════════════════════════════════════════════════════════════ */

/**
 * 鲸的躯体。
 *
 * 关键特征（每一笔对应真实座头鲸的解剖）：
 * - 吻端圆钝，额隆隆起；
 * - **下颌线比背线更早下沉** —— 这是鲸与鱼的分界；
 * - 背弧最高点在体长 35% 处，之后平缓下滑；
 * - 尾柄在 78% 处急剧收细到原来的三分之一。
 */
const WHALE_BODY_PATH = `
  M 30 500
  C 34 448, 70 406, 130 386
  C 190 366, 262 358, 340 358
  C 430 358, 512 368, 580 388
  C 640 406, 686 428, 706 454
  C 718 470, 722 490, 716 510
  C 708 540, 684 564, 646 582
  C 600 604, 536 618, 466 620
  C 396 622, 330 612, 276 594
  C 218 574, 172 546, 140 516
  C 108 486, 76 472, 48 480
  C 36 483, 30 490, 30 500
  Z
`;

/**
 * 尾鳍：从尾柄接出，两叶向后张开。
 *
 * 侧视时尾叶的垂直张开必须克制：真实座头鲸的尾叶虽然宽大，
 * 但侧视角度下它们向后延伸得多、上下张开得少。
 */
const WHALE_TAIL_PATH = `
  M 700 470
  C 736 464, 772 454, 806 440
  C 848 422, 890 396, 928 368
  C 940 358, 956 362, 952 376
  C 940 418, 922 458, 904 490
  C 896 505, 890 496, 890 500
  C 890 504, 896 495, 904 510
  C 922 542, 940 582, 952 624
  C 956 638, 940 642, 928 632
  C 890 604, 848 578, 806 560
  C 772 546, 736 536, 700 530
  Z
`;

/** 近侧胸鳍：长而弯，沿身体向后下方扫。 */
const WHALE_FIN_NEAR_PATH = `
  M 292 596
  C 330 604, 366 624, 396 650
  C 428 678, 450 708, 460 734
  C 464 748, 456 756, 442 752
  C 414 746, 384 726, 360 700
  C 334 672, 312 640, 300 614
  Z
`;

/** 远侧胸鳍：被躯体挡住大半，只露出一角。 */
const WHALE_FIN_FAR_PATH = `
  M 330 404
  C 366 388, 402 384, 430 396
  C 442 402, 442 412, 430 416
  C 400 424, 366 422, 340 414
  Z
`;

/** 背鳍：小而钝，落在背弧最高点之后。 */
const WHALE_DORSAL_PATH = `
  M 470 362
  C 486 344, 502 330, 516 324
  C 524 321, 530 326, 528 336
  C 522 356, 512 376, 502 390
  Z
`;

/* ══════════════════════════════════════════════════════════════
 * 鹰：头朝右，双翼展开
 * ══════════════════════════════════════════════════════════════ */

/**
 * 鹰的躯干：胸部饱满、腹部内收。
 *
 * 早期版本躯干太小，双翼抢走全部视觉权重，整只鸟读成「两片刀」。
 * 现在躯干占画布宽度的三分之一，头颈与尾羽都有明确体量。
 */
const EAGLE_BODY_PATH = `
  M 470 500
  C 474 456, 500 420, 546 400
  C 596 378, 656 374, 706 388
  C 752 400, 786 424, 800 456
  C 810 478, 806 502, 790 520
  C 764 548, 712 566, 650 570
  C 588 574, 530 562, 494 542
  C 472 530, 464 516, 470 500
  Z
`;

/**
 * 头颈与钩喙。
 *
 * 从躯干前缘（x≈790）接出，与躯干重叠，读起来是一体。
 * 钩喙向右下弯 —— 这是猛禽最直接的识别特征。
 */
const EAGLE_HEAD_PATH = `
  M 762 470
  C 792 446, 830 434, 868 438
  C 900 442, 928 456, 946 476
  C 954 486, 950 496, 938 494
  C 904 488, 868 480, 834 478
  C 800 476, 774 472, 762 470
  Z
`;

/**
 * 上翼：向后上方掠出。
 *
 * 前缘外凸、后缘内凹，翼尖有四枚分离的初级飞羽。
 * 四道缺口是「鹰」最重要的识别特征，少了它们就只是一片翅膀形状的叶子。
 *
 * 翼根落在肩部 (700, 430)，与躯干重叠；翼尖落在 (240, 130)。
 */
const EAGLE_WING_UP_PATH = `
  M 706 428
  C 668 380, 596 308, 508 248
  C 438 200, 362 162, 296 140
  C 262 129, 236 122, 224 128
  C 214 134, 222 148, 238 158
  C 224 160, 220 174, 234 184
  C 220 188, 218 202, 232 212
  C 218 216, 216 230, 230 240
  C 216 244, 216 258, 230 268
  C 238 274, 250 278, 262 280
  C 312 306, 368 346, 414 394
  C 456 438, 480 484, 486 522
  C 528 518, 580 534, 616 534
  Z
`;

/**
 * 下翼：向后下方掠出，比上翼短一成五。
 *
 * 一上一下、一长一短，才有「侧身滑翔」的立体感；
 * 两翼等长等角会立刻读成十字或纸飞机。
 */
const EAGLE_WING_DOWN_PATH = `
  M 640 556
  C 602 604, 530 676, 442 736
  C 372 784, 296 822, 230 844
  C 196 855, 170 862, 158 856
  C 148 850, 156 836, 172 826
  C 158 824, 154 810, 168 800
  C 154 796, 152 782, 166 772
  C 152 768, 150 754, 164 744
  C 150 740, 150 726, 164 716
  C 172 710, 184 706, 196 704
  C 246 678, 302 638, 348 590
  C 390 546, 414 500, 420 462
  C 462 466, 514 450, 550 450
  Z
`;

/** 尾羽：向后展开的扇形，末端有分叉。 */
const EAGLE_TAIL_PATH = `
  M 520 552
  C 476 574, 424 600, 372 618
  C 330 632, 296 640, 278 634
  C 266 630, 268 616, 282 604
  C 270 598, 272 582, 288 572
  C 278 564, 284 548, 302 540
  C 294 530, 304 514, 324 510
  C 362 490, 412 468, 466 452
  Z
`;

/* ══════════════════════════════════════════════════════════════
 * 路径解析与采样
 * ══════════════════════════════════════════════════════════════ */

/** 解析 SVG 路径为离散点。只支持 M / L / C / Z，足够描述闭合轮廓。 */
function parsePath(d: string, samplesPerCurve = 20): Point[] {
  const tokens = d.replace(/,/g, ' ').trim().split(/\s+/);
  const points: Point[] = [];
  let i = 0;
  let cur: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  const num = (): number => Number(tokens[i++]);

  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === 'M') {
      cur = { x: num(), y: num() };
      start = cur;
      points.push(cur);
    } else if (cmd === 'L') {
      cur = { x: num(), y: num() };
      points.push(cur);
    } else if (cmd === 'C') {
      const c1 = { x: num(), y: num() };
      const c2 = { x: num(), y: num() };
      const end = { x: num(), y: num() };
      for (let s = 1; s <= samplesPerCurve; s++) {
        const t = s / samplesPerCurve;
        const mt = 1 - t;
        points.push({
          x: mt * mt * mt * cur.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * end.x,
          y: mt * mt * mt * cur.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * end.y,
        });
      }
      cur = end;
    } else if (cmd === 'Z' || cmd === 'z') {
      points.push(start);
      cur = start;
    }
  }
  return points;
}

/** 路径 → 多边形（除以 1000 归一化到 0..1）。 */
function pathToPolygon(d: string): Polygon {
  return parsePath(d).map((p) => ({ x: p.x / 1000, y: p.y / 1000 }));
}

/** 点是否在多边形内（射线法）。 */
export function insidePolygon(px: number, py: number, polygon: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** 点是否落在形体内。 */
export function insideShape(px: number, py: number, shape: Shape): boolean {
  for (const polygon of shape) {
    if (insidePolygon(px, py, polygon)) return true;
  }
  return false;
}

/** 形体的包围盒。 */
export function shapeBounds(shape: Shape): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polygon of shape) {
    for (const point of polygon) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

/** 归一化：居中并缩放到 0..1 内。只在采样时调用一次。 */
export function normalizeShape(shape: Shape, fill = 0.92): Shape {
  const bounds = shapeBounds(shape);
  const width = Math.max(1e-6, bounds.maxX - bounds.minX);
  const height = Math.max(1e-6, bounds.maxY - bounds.minY);
  const scale = fill / Math.max(width, height);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return shape.map((polygon) =>
    polygon.map((point) => ({
      x: 0.5 + (point.x - cx) * scale,
      y: 0.5 + (point.y - cy) * scale,
    })),
  );
}

/** Halton 低差异序列，基 2 与 3。 */
export function halton(index: number, base: number): number {
  let result = 0;
  let fraction = 1 / base;
  let i = index;
  while (i > 0) {
    result += (i % base) * fraction;
    i = Math.floor(i / base);
    fraction /= base;
  }
  return result;
}

/* ══════════════════════════════════════════════════════════════
 * 静态点云：带变形元数据
 * ══════════════════════════════════════════════════════════════ */

/** 每个点的字段数：x、y、depth、grain。 */
export const POINT_STRIDE = 4;

/**
 * 静态点云 + 变形元数据。
 *
 * 点云本身是**静止姿态**，永不变形；每帧的变形由元数据驱动：
 * - `waveCos` / `waveSin` / `waveAmp`：预计算的身体行波三角项；
 * - `offX` / `offY`：相对所属部件旋转原点的偏移。
 *
 * 这样每帧只需要「每个部件一次 sin/cos」+ 纯算术，O(n) 且无分配。
 */
export interface CreatureCloud {
  /** 点数。 */
  count: number;
  /** 静止位置。 */
  x: Float32Array;
  y: Float32Array;
  /** 到边界的归一化距离 0..1，用于体积感。 */
  depth: Float32Array;
  /** 固有相位 0..1，用于每颗粒子独立呼吸。 */
  grain: Float32Array;
  /** 部件编号，见 `PART`。 */
  part: Uint8Array;
  /** 行波：预计算的 cos(k) 与 sin(k)，k = t × 1.8π。 */
  waveCos: Float32Array;
  waveSin: Float32Array;
  /** 行波幅度（0 表示该点不参与行波）。 */
  waveAmp: Float32Array;
  /** 相对部件旋转原点的偏移。 */
  offX: Float32Array;
  offY: Float32Array;
  /** 各部件旋转原点。 */
  pivots: { tail: Point; limbA: Point; limbB: Point };
  /** 归一化包围盒，供落水反解使用。 */
  minY: number;
  maxY: number;
}

/**
 * 抖动网格采样。
 *
 * 点在规则格点上随机偏移不到半格：密度处处一致、轮廓边界清晰。
 * 纯随机拒绝采样会得到一层「灰雾」，看不出轮廓。
 *
 * 只在采样静止姿态时调用一次，不进入逐帧循环。
 */
function samplePolygons(
  parts: readonly { shape: Shape; part: PartId; weight: number }[],
  count: number,
): { xs: Float32Array; ys: Float32Array; depth: Float32Array; grain: Float32Array; part: Uint8Array } {
  const all: Polygon[] = [];
  for (const p of parts) all.push(...p.shape);
  const bounds = shapeBounds(all);
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);
  const area = spanX * spanY;

  // 先按面积估格距，再按实际命中率收缩，保证采满。
  let cell = Math.sqrt(area / Math.max(1, count * 0.55));
  let px: number[] = [];
  let py: number[] = [];
  let pp: number[] = [];

  for (let attempt = 0; attempt < 8; attempt++) {
    px = [];
    py = [];
    pp = [];
    const cols = Math.max(1, Math.ceil(spanX / cell));
    const rows = Math.max(1, Math.ceil(spanY / cell));
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const jx = (halton(index + 1, 2) - 0.5) * cell * 0.85;
        const jy = (halton(index + 1, 3) - 0.5) * cell * 0.85;
        const x = bounds.minX + (col + 0.5) * cell + jx;
        const y = bounds.minY + (row + 0.5) * cell + jy;
        // 找到命中的部件（后绘制的优先，与绘制顺序一致）。
        let hit = -1;
        for (let k = parts.length - 1; k >= 0; k--) {
          if (insideShape(x, y, parts[k].shape)) {
            hit = k;
            break;
          }
        }
        if (hit < 0) continue;
        px.push(x);
        py.push(y);
        pp.push(parts[hit].part);
      }
    }
    if (px.length >= count) break;
    cell *= 0.84;
  }

  const found = px.length;
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  const depth = new Float32Array(count);
  const grain = new Float32Array(count);
  const part = new Uint8Array(count);
  if (found === 0) return { xs, ys, depth, grain, part };

  const maxReach = Math.min(spanX, spanY) * 0.5;
  const rayStep = Math.max(cell * 0.9, 0.006);

  for (let i = 0; i < count; i++) {
    const src = Math.min(found - 1, Math.floor((i * found) / count));
    const x = xs[i] = px[src];
    const y = ys[i] = py[src];
    part[i] = pp[src];
    grain[i] = halton(i + 1, 5);

    // 8 方向射线求最近的边界距离（只在采样时算一次）。
    let nearest = maxReach;
    for (let d = 0; d < 8; d++) {
      const angle = (d / 8) * Math.PI * 2;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      let dist = 0;
      while (dist < maxReach) {
        dist += rayStep;
        if (!insideShape(x + dx * dist, y + dy * dist, all)) break;
      }
      if (dist < nearest) nearest = dist;
    }
    depth[i] = Math.max(0, Math.min(1, nearest / Math.max(1e-6, maxReach)));
  }
  return { xs, ys, depth, grain, part };
}

/**
 * 归一化参数：把路径空间映射到 0..1 的缩放与平移。
 *
 * 单独抽出来，是因为旋转原点必须用**同一组参数**变换，
 * 否则 pivot 与轮廓对不上（见 `WHALE_PIVOT_RAW` 的注释）。
 */
interface NormalizeTransform {
  scale: number;
  cx: number;
  cy: number;
}

/** 把一组多边形统一归一化，并返回所用的变换参数。 */
function normalizedShapes(entries: readonly { shape: Shape; part: PartId; weight: number }[]): {
  entries: { shape: Shape; part: PartId; weight: number }[];
  transform: NormalizeTransform;
} {
  const all: Polygon[] = [];
  for (const e of entries) all.push(...e.shape);
  const bounds = shapeBounds(all);
  const width = Math.max(1e-6, bounds.maxX - bounds.minX);
  const height = Math.max(1e-6, bounds.maxY - bounds.minY);
  const transform: NormalizeTransform = {
    scale: 0.92 / Math.max(width, height),
    cx: (bounds.minX + bounds.maxX) / 2,
    cy: (bounds.minY + bounds.maxY) / 2,
  };
  return {
    entries: entries.map((e) => ({
      ...e,
      shape: e.shape.map((poly) =>
        poly.map((p) => ({
          x: 0.5 + (p.x - transform.cx) * transform.scale,
          y: 0.5 + (p.y - transform.cy) * transform.scale,
        })),
      ),
    })),
    transform,
  };
}

/**
 * 用同一组变换参数映射一个点。
 *
 * `p` 是**路径空间**坐标（0..1000），因此先除以 1000 再套用归一化，
 * 与 `pathToPolygon` 的处理保持一致。漏掉这一步会让 pivot 落在
 * 700 而不是 0.7，鳍就会绕着一个远在画布外的点转。
 */
function applyTransform(p: Point, t: NormalizeTransform): Point {
  const x = p.x / 1000;
  const y = p.y / 1000;
  return { x: 0.5 + (x - t.cx) * t.scale, y: 0.5 + (y - t.cy) * t.scale };
}

/**
 * 旋转原点必须与轮廓走**同一次归一化**。
 *
 * 早期版本把 pivot 写成归一化后的估算值，而轮廓经过 normalizeShape 的
 * 缩放与平移，两者对不上，结果鳍绕着一个不在自己身上的点转，
 * 看起来像从身体上脱落。
 *
 * 现在 pivot 用路径空间坐标声明，归一化时一起变换。
 */
const WHALE_PIVOT_RAW = {
  tail: { x: 706, y: 500 },
  limbA: { x: 296, y: 600 },
  limbB: { x: 332, y: 410 },
};

const EAGLE_PIVOT_RAW = {
  tail: { x: 522, y: 552 },
  limbA: { x: 706, y: 430 },
  limbB: { x: 640, y: 556 },
};

/**
 * 构建鲸的静态点云。
 *
 * 只在首次取用时执行一次，之后所有帧复用。
 */
function buildWhaleCloud(count: number): CreatureCloud {
  const normalized = normalizedShapes([
    { shape: [pathToPolygon(WHALE_BODY_PATH)], part: PART.BODY, weight: 1 },
    { shape: [pathToPolygon(WHALE_TAIL_PATH)], part: PART.TAIL, weight: 1 },
    { shape: [pathToPolygon(WHALE_FIN_NEAR_PATH)], part: PART.LIMB_A, weight: 1 },
    { shape: [pathToPolygon(WHALE_FIN_FAR_PATH)], part: PART.LIMB_B, weight: 1 },
    { shape: [pathToPolygon(WHALE_DORSAL_PATH)], part: PART.CREST, weight: 1 },
  ]);
  const entries = normalized.entries;
  const t = normalized.transform;
  const pivots = {
    tail: applyTransform(WHALE_PIVOT_RAW.tail, t),
    limbA: applyTransform(WHALE_PIVOT_RAW.limbA, t),
    limbB: applyTransform(WHALE_PIVOT_RAW.limbB, t),
  };
  const sampled = samplePolygons(entries, count);

  const waveCos = new Float32Array(count);
  const waveSin = new Float32Array(count);
  const waveAmp = new Float32Array(count);
  const offX = new Float32Array(count);
  const offY = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const p = sampled.part[i];
    const x = sampled.xs[i];
    const y = sampled.ys[i];

    // 行波：波幅沿体长递增（头 0.15、尾 1.0）。
    // 预计算 cos(k)/sin(k)，每帧只需一次 sin(phase)、cos(phase)。
    const t = Math.max(0, Math.min(1, x));
    const k = t * Math.PI * 1.8;
    waveCos[i] = Math.cos(k);
    waveSin[i] = Math.sin(k);
    const envelope = Math.pow(t, 1.6);
    waveAmp[i] =
      p === PART.BODY ? 0.026 * envelope : p === PART.TAIL ? 0.026 * envelope : p === PART.CREST ? 0.016 * envelope : 0;

    // 旋转偏移：相对所属部件的原点。
    const pivot =
      p === PART.TAIL ? pivots.tail : p === PART.LIMB_A ? pivots.limbA : p === PART.LIMB_B ? pivots.limbB : { x, y };
    offX[i] = x - pivot.x;
    offY[i] = y - pivot.y;
  }

  const bounds = shapeBounds(entries.flatMap((e) => e.shape));
  return {
    count,
    x: sampled.xs,
    y: sampled.ys,
    depth: sampled.depth,
    grain: sampled.grain,
    part: sampled.part,
    waveCos,
    waveSin,
    waveAmp,
    offX,
    offY,
    pivots,
    minY: bounds.minY,
    maxY: bounds.maxY,
  };
}

/** 构建鹰的静态点云。 */
function buildEagleCloud(count: number): CreatureCloud {
  const normalized = normalizedShapes([
    { shape: [pathToPolygon(EAGLE_BODY_PATH)], part: PART.BODY, weight: 1 },
    { shape: [pathToPolygon(EAGLE_HEAD_PATH)], part: PART.CREST, weight: 1 },
    { shape: [pathToPolygon(EAGLE_WING_UP_PATH)], part: PART.LIMB_A, weight: 1 },
    { shape: [pathToPolygon(EAGLE_WING_DOWN_PATH)], part: PART.LIMB_B, weight: 1 },
    { shape: [pathToPolygon(EAGLE_TAIL_PATH)], part: PART.TAIL, weight: 1 },
  ]);
  const entries = normalized.entries;
  const t = normalized.transform;
  const pivots = {
    tail: applyTransform(EAGLE_PIVOT_RAW.tail, t),
    limbA: applyTransform(EAGLE_PIVOT_RAW.limbA, t),
    limbB: applyTransform(EAGLE_PIVOT_RAW.limbB, t),
  };
  const sampled = samplePolygons(entries, count);

  const waveCos = new Float32Array(count);
  const waveSin = new Float32Array(count);
  const waveAmp = new Float32Array(count);
  const offX = new Float32Array(count);
  const offY = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const p = sampled.part[i];
    const x = sampled.xs[i];
    const y = sampled.ys[i];

    // 鹰几乎不做身体行波（飞行姿态稳定），只保留极轻微的起伏。
    const t = Math.max(0, Math.min(1, x));
    const k = t * Math.PI * 1.4;
    waveCos[i] = Math.cos(k);
    waveSin[i] = Math.sin(k);
    waveAmp[i] = p === PART.BODY ? 0.006 : 0;

    const pivot =
      p === PART.TAIL ? pivots.tail : p === PART.LIMB_A ? pivots.limbA : p === PART.LIMB_B ? pivots.limbB : { x, y };
    offX[i] = x - pivot.x;
    offY[i] = y - pivot.y;
  }

  const bounds = shapeBounds(entries.flatMap((e) => e.shape));
  return {
    count,
    x: sampled.xs,
    y: sampled.ys,
    depth: sampled.depth,
    grain: sampled.grain,
    part: sampled.part,
    waveCos,
    waveSin,
    waveAmp,
    offX,
    offY,
    pivots,
    minY: bounds.minY,
    maxY: bounds.maxY,
  };
}

const cloudCache = new Map<string, CreatureCloud>();

/**
 * 取静态点云（按形体与点数缓存）。
 *
 * 注意：**不包含姿态**。姿态在渲染时按帧解析计算，
 * 因此不存在量化台阶，也不会每帧重采样。
 */
export function creatureCloud(kind: 'whale' | 'eagle', count: number): CreatureCloud {
  const key = `${kind}|${count}`;
  const hit = cloudCache.get(key);
  if (hit !== undefined) return hit;
  const cloud = kind === 'whale' ? buildWhaleCloud(count) : buildEagleCloud(count);
  cloudCache.set(key, cloud);
  return cloud;
}

/** 清空缓存（测试用）。 */
export function clearShapeCache(): void {
  cloudCache.clear();
}

/**
 * 逐帧解析变形。
 *
 * 这是动画的全部计算量：每个部件一次 `sin/cos`，之后是纯算术。
 * 没有任何路径解析、采样或命中测试，因此可以稳定跑满 60fps。
 *
 * @param cloud 静态点云。
 * @param phase 身体行波相位（弧度）。
 * @param tailAngle 尾鳍旋转角（弧度）。
 * @param limbAAngle 近侧肢体旋转角（弧度）。
 * @param limbBAngle 远侧肢体旋转角（弧度）。
 * @param out 输出缓冲（长度 = count × POINT_STRIDE）。可复用，避免每帧分配。
 * @returns 输出缓冲。
 */
export function deformCreature(
  cloud: CreatureCloud,
  phase: number,
  tailAngle: number,
  limbAAngle: number,
  limbBAngle: number,
  out: Float32Array,
): Float32Array {
  const { count, x, y, depth, grain, part, waveCos, waveSin, waveAmp, offX, offY, pivots } = cloud;

  // 每帧每个部件只算一次三角函数。
  const phaseSin = Math.sin(phase);
  const phaseCos = Math.cos(phase);
  const tailCos = Math.cos(tailAngle);
  const tailSin = Math.sin(tailAngle);
  const aCos = Math.cos(limbAAngle);
  const aSin = Math.sin(limbAAngle);
  const bCos = Math.cos(limbBAngle);
  const bSin = Math.sin(limbBAngle);

  for (let i = 0; i < count; i++) {
    const base = i * POINT_STRIDE;
    const p = part[i];

    // 1. 身体行波：sin(phase + k) 用和角公式展开，避免逐点三角函数。
    let px = x[i];
    let py = y[i] + waveAmp[i] * (phaseSin * waveCos[i] + phaseCos * waveSin[i]);

    // 2. 部件旋转。
    if (p === PART.TAIL) {
      const ox = offX[i];
      const oy = offY[i];
      px = pivots.tail.x + ox * tailCos - oy * tailSin;
      py = pivots.tail.y + ox * tailSin + oy * tailCos;
      // 尾鳍跟着身体一起摆。
      py += waveAmp[i] * (phaseSin * waveCos[i] + phaseCos * waveSin[i]);
    } else if (p === PART.LIMB_A) {
      const ox = offX[i];
      const oy = offY[i];
      px = pivots.limbA.x + ox * aCos - oy * aSin;
      py = pivots.limbA.y + ox * aSin + oy * aCos;
    } else if (p === PART.LIMB_B) {
      const ox = offX[i];
      const oy = offY[i];
      px = pivots.limbB.x + ox * bCos - oy * bSin;
      py = pivots.limbB.y + ox * bSin + oy * bCos;
    }

    out[base] = px;
    out[base + 1] = py;
    out[base + 2] = depth[i];
    out[base + 3] = grain[i];
  }
  return out;
}

/** 分配一帧的输出缓冲。 */
export function createFrameBuffer(count: number): Float32Array {
  return new Float32Array(count * POINT_STRIDE);
}

/** 取鲸的静止轮廓，供测试与调试使用。 */
export function whaleShape(): Shape {
  return normalizedShapes([
    { shape: [pathToPolygon(WHALE_BODY_PATH)], part: PART.BODY, weight: 1 },
    { shape: [pathToPolygon(WHALE_TAIL_PATH)], part: PART.TAIL, weight: 1 },
    { shape: [pathToPolygon(WHALE_FIN_NEAR_PATH)], part: PART.LIMB_A, weight: 1 },
    { shape: [pathToPolygon(WHALE_FIN_FAR_PATH)], part: PART.LIMB_B, weight: 1 },
    { shape: [pathToPolygon(WHALE_DORSAL_PATH)], part: PART.CREST, weight: 1 },
  ]).entries.flatMap((e) => e.shape);
}

/** 取鹰的静止轮廓。 */
export function eagleShape(): Shape {
  return normalizedShapes([
    { shape: [pathToPolygon(EAGLE_BODY_PATH)], part: PART.BODY, weight: 1 },
    { shape: [pathToPolygon(EAGLE_HEAD_PATH)], part: PART.CREST, weight: 1 },
    { shape: [pathToPolygon(EAGLE_WING_UP_PATH)], part: PART.LIMB_A, weight: 1 },
    { shape: [pathToPolygon(EAGLE_WING_DOWN_PATH)], part: PART.LIMB_B, weight: 1 },
    { shape: [pathToPolygon(EAGLE_TAIL_PATH)], part: PART.TAIL, weight: 1 },
  ]).entries.flatMap((e) => e.shape);
}
