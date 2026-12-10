/** 缓动与区间工具：全部无副作用，供时间轴与渲染共用。 */

/** 把 v 夹到 [0, 1]。 */
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** 线性插值。 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 三次缓入缓出。 */
export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** 三次缓出，用于「快速抵达后减速」的位移段。 */
export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

/** 三次缓入，用于「加速离开」的位移段。 */
export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

/** 平滑阶跃：edge0 之前为 0，edge1 之后为 1。 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * 区间内进度：`elapsed` 落在 [from, to] 时返回 0..1，区间外夹取。
 * 这是时间轴唯一的「取阶段进度」入口，避免各处各写一套除法。
 */
export function segmentProgress(elapsed: number, from: number, to: number): number {
  if (to <= from) return elapsed >= to ? 1 : 0;
  return clamp01((elapsed - from) / (to - from));
}

/**
 * 分段关键帧插值。
 * `stops` 必须按时间升序；用于把一串镜头关键位置连成连续位移。
 */
export function sampleStops<T>(
  elapsed: number,
  stops: readonly { at: number; value: T }[],
  mix: (a: T, b: T, t: number) => T,
): T {
  if (stops.length === 0) throw new Error('sampleStops 需要至少一个关键帧');
  const first = stops[0];
  if (elapsed <= first.at) return first.value;
  for (let i = 1; i < stops.length; i++) {
    const prev = stops[i - 1];
    const next = stops[i];
    if (elapsed <= next.at) {
      return mix(prev.value, next.value, segmentProgress(elapsed, prev.at, next.at));
    }
  }
  return stops[stops.length - 1].value;
}

/** 数值关键帧插值的便捷包装。 */
export function sampleNumber(elapsed: number, stops: readonly { at: number; value: number }[]): number {
  return sampleStops(elapsed, stops, lerp);
}

/** 二维点。 */
export interface Point2 {
  x: number;
  y: number;
}

/**
 * Catmull-Rom 样条采样。
 *
 * 为什么不直接用 `sampleStops` + `lerp`：那等价于把关键帧连成折线，
 * 主体走起来是「一段一段的直线」，拐点处还能看到速度突变。
 * Catmull-Rom 经过每个控制点且切线连续，天然给出弧线与缓入缓出，
 * 这正是鲸鱼摆尾前进、鹏鸟划抛物线所需要的。
 *
 * @param elapsed 当前时刻（毫秒）。
 * @param stops 控制点，按 `at` 升序。
 * @param tension 张力，0.5 是标准 Catmull-Rom。
 */
export function sampleSpline(
  elapsed: number,
  stops: readonly { at: number; value: Point2 }[],
  tension = 0.5,
): Point2 {
  if (stops.length === 0) throw new Error('sampleSpline 需要至少一个控制点');
  if (stops.length === 1) return stops[0].value;

  // 找到当前所在区间。
  let index = 0;
  for (let i = 1; i < stops.length; i++) {
    if (elapsed <= stops[i].at) {
      index = i - 1;
      break;
    }
    index = i - 1;
  }
  const p1 = stops[index];
  const p2 = stops[index + 1] ?? stops[index];
  // 端点用外推的虚拟控制点，避免样条在首尾「甩出去」。
  const p0 = stops[index - 1] ?? p1;
  const p3 = stops[index + 2] ?? p2;

  const span = Math.max(1e-6, p2.at - p1.at);
  const t = clamp01((elapsed - p1.at) / span);
  const t2 = t * t;
  const t3 = t2 * t;

  // Catmull-Rom 基函数（tension 越大越贴近控制多边形）。
  const m1x = (p2.value.x - p0.value.x) * tension;
  const m1y = (p2.value.y - p0.value.y) * tension;
  const m2x = (p3.value.x - p1.value.x) * tension;
  const m2y = (p3.value.y - p1.value.y) * tension;

  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return {
    x: h00 * p1.value.x + h10 * m1x + h01 * p2.value.x + h11 * m2x,
    y: h00 * p1.value.y + h10 * m1y + h01 * p2.value.y + h11 * m2y,
  };
}
