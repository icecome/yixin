/**
 * 分镜时间轴。
 *
 * 整段动画的**唯一事实来源**：阶段边界、轨迹、生物参数、姿态、
 * 水花与光晕，全部由 `buildFrame` 这个纯函数算出。
 *
 * 三条设计决定，对应前几版的失败：
 *
 * 1. **没有镜像翻转**。鲸的参数是 `headRight: false`（头朝左），
 *    鹏是 `headRight: true`（头朝右）。两者各自就是前进方向，
 *    整段动画不需要旋转也不需要镜像，因此不会「像一张纸翻过来」。
 * 2. **形变是参数过渡**。躯干长度收缩、尾鳍缩小、肢体从「一片鳍」
 *    变成「带飞羽的翼」——这些都在 `CreatureSpec` 里，
 *    形变就是这组数字的插值，不是两团点云淡入淡出。
 * 3. **身体始终在动**。脊柱行波、尾鳍摆动、肢体摆动是三个独立相位，
 *    即使主体位移很小，画面也在持续游动 / 振翅。
 */
import {
  clamp01,
  easeInOutCubic,
  lerp,
  sampleNumber,
  sampleSpline,
  segmentProgress,
  smoothstep,
  type Point2,
} from './easing';
import { creatureCloud } from './shapes';
import type { SceneFrame, SceneLayout, ScenePhaseId, SplashBurst, SubjectTransform } from './types';

/** 整段动画总时长（毫秒）。 */
export const SCENE_DURATION_MS = 13000;

/** 一个镜头的边界。 */
export interface ScenePhase {
  id: ScenePhaseId;
  from: number;
  to: number;
  label: string;
}

/**
 * 分镜表。
 *
 * 前三段是「鲸游过来并化为鹏」，后四段是「鹏沿抛物线飞到右侧落水」。
 */
export const SCENE_PHASES: readonly ScenePhase[] = [
  { id: 'sea', from: 0, to: 900, label: '海面浮现' },
  { id: 'whale-enter', from: 900, to: 4200, label: '鲸鱼游来' },
  { id: 'whale-gather', from: 4200, to: 5400, label: '收头收尾' },
  { id: 'morph', from: 5400, to: 7400, label: '鳍生双翼' },
  { id: 'peng-climb', from: 7400, to: 9400, label: '振翅爬升' },
  { id: 'peng-apex', from: 9400, to: 10700, label: '越顶滑翔' },
  { id: 'peng-descend', from: 10700, to: 12000, label: '俯冲' },
  { id: 'peng-land', from: 12000, to: 13000, label: '落于水面' },
] as const;

/** 段 a 的结束时刻（毫秒），也是段 b 的起点。 */
export const SEGMENT_A_END_MS = 7400;

/**
 * 主体质心轨迹的控制点（视口归一化坐标）。
 *
 * 段 a：鲸从右侧贴着水面以上游向左中（y 在 0.55~0.62，高于海平线 0.72，
 * 整只鲸可见，不会被水面切掉）；
 * 段 b：化鹏后沿一条**抛物线**爬升到右上方、再俯冲到右侧水面。
 */
const PATH_STOPS: readonly { at: number; value: Point2 }[] = [
  { at: 900, value: { x: 1.08, y: 0.6 } },
  { at: 2000, value: { x: 0.86, y: 0.585 } },
  { at: 3100, value: { x: 0.64, y: 0.57 } },
  { at: 4200, value: { x: 0.46, y: 0.555 } },
  { at: 5400, value: { x: 0.36, y: 0.53 } },
  { at: 6400, value: { x: 0.34, y: 0.48 } },
  { at: 7400, value: { x: 0.37, y: 0.42 } },
  { at: 8400, value: { x: 0.46, y: 0.32 } },
  { at: 9400, value: { x: 0.58, y: 0.245 } },
  { at: 10100, value: { x: 0.69, y: 0.225 } },
  { at: 10700, value: { x: 0.76, y: 0.255 } },
  { at: 11300, value: { x: 0.81, y: 0.39 } },
  { at: 12000, value: { x: 0.8, y: 0.56 } },
  { at: 13000, value: { x: 0.78, y: 0.62 } },
];

/** 整体缩放关键帧。 */
const SCALE_STOPS: readonly { at: number; value: number }[] = [
  { at: 900, value: 1 },
  { at: 4200, value: 1.06 },
  { at: 5400, value: 0.98 },
  { at: 7400, value: 1.1 },
  { at: 9400, value: 1.04 },
  { at: 12000, value: 0.99 },
  { at: 13000, value: 1.02 },
];

/** 云团松紧。 */
const LOOSE_STOPS: readonly { at: number; value: number }[] = [
  { at: 900, value: 0.1 },
  { at: 4200, value: 0.08 },
  { at: 5400, value: 0.26 },
  { at: 6400, value: 0.32 },
  { at: 7400, value: 0.18 },
  { at: 9400, value: 0.1 },
  { at: 13000, value: 0.1 },
];

/** 一次水花爆发的时间表。 */
const BURSTS: readonly { at: number; duration: number; x: number; y: number; strength: number; seed: number }[] = [
  { at: 11800, duration: 2000, x: 0.795, y: 0, strength: 0.9, seed: 29 },
];

/** 当前阶段判定。 */
export function phaseAt(elapsedMs: number): ScenePhase {
  for (const phase of SCENE_PHASES) {
    if (elapsedMs < phase.to) return phase;
  }
  return SCENE_PHASES[SCENE_PHASES.length - 1];
}

/** 半周期凸起：区间内 0→1→0。 */
function bump(elapsed: number, from: number, to: number): number {
  const p = segmentProgress(elapsed, from, to);
  if (p <= 0 || p >= 1) return 0;
  return Math.sin(Math.PI * p);
}

/** 视口归一化 y → CSS 像素。 */
function toPixelsY(ratio: number, layout: SceneLayout): number {
  return ratio * layout.height;
}

/**
 * 求「让点云最低点刚好落在 `seaLine`」时的质心 y（视口归一化）。
 *
 * 落水镜头必须反解而不是写死：`layout.unit` 随视口变化，
 * 写死的值在窄屏会让鹏一半沉进水里、宽屏又浮在半空。
 */
export function restOnWaterY(
  maxY: number,
  seaLine: number,
  layout: SceneLayout,
  scale = 1,
): number {
  const worldY = seaLine - (maxY - 0.5) * layout.unit * scale;
  return worldY / layout.height;
}

/**
 * 整体俯仰。
 *
 * 主体从不翻转：鲸头朝左、鹏头朝右，各自就是前进方向。
 * 这里只给极小的俯仰，让爬升与俯冲略有倾角，落水后回正。
 */
function pitchAt(elapsed: number): number {
  const climb = smoothstep(7400, 9200, elapsed) * (1 - smoothstep(9800, 10700, elapsed));
  // 俯冲的倾角在触水后收回，终态是水平的。
  const dive = smoothstep(10800, 11600, elapsed) * (1 - smoothstep(12100, 12800, elapsed));
  return -0.1 * climb + 0.1 * dive;
}

/** 滚转角：由轨迹曲率给出，转弯时向内倾斜。 */
function bankAt(elapsed: number): number {
  const a = sampleSpline(elapsed - 240, PATH_STOPS);
  const b = sampleSpline(elapsed, PATH_STOPS);
  const c = sampleSpline(elapsed + 240, PATH_STOPS);
  const curvature = c.x - 2 * b.x + a.x + (c.y - 2 * b.y + a.y) * 0.6;
  return Math.max(-0.16, Math.min(0.16, -curvature * 4));
}

/**
 * 形变进度 0..1。
 *
 * 分两段、刻意重叠：
 * - 5400–6900：鲸的躯干缩短、尾鳍缩小（「收头收尾」）；
 * - 6200–7400：肢体伸长、飞羽出现（「鳍生双翼」）。
 * 中段两者同时发生，读起来是「变形」而不是「换图」。
 */
function morphAt(elapsed: number): number {
  return easeInOutCubic(segmentProgress(elapsed, 5400, 7400));
}

/**
 * 当前形体种类。
 *
 * 形变过半时从鲸切到鹰。两侧的轮廓是手绘的，无法逐点插值，
 * 所以用「鲸收缩淡出 + 鹰展开淡入」的方式过渡 —— 与 DSH 那只鲸
 * 用光晕遮住形变瞬间是同一个思路。
 */
export function kindAt(elapsed: number): 'whale' | 'eagle' {
  return morphAt(elapsed) < 0.5 ? 'whale' : 'eagle';
}

/** 计算一帧状态。`elapsedMs` 会被夹到 [0, SCENE_DURATION_MS]。 */
export function buildFrame(elapsedMs: number, layout: SceneLayout, intensity = 1): SceneFrame {
  const elapsed = Math.max(0, Math.min(SCENE_DURATION_MS, elapsedMs));
  const power = Math.max(0, Math.min(1, intensity));
  const phase = phaseAt(elapsed);
  const phaseProgress = segmentProgress(elapsed, phase.from, phase.to);
  const done = elapsed >= SCENE_DURATION_MS;

  const here = sampleSpline(elapsed, PATH_STOPS);
  const next = sampleSpline(elapsed + 40, PATH_STOPS);

  // 三个独立相位：身体行波、尾鳍摆动、肢体摆动。
  // 相位与位移解耦，主体停住时部件仍在动。
  const wave = elapsed / 620;
  const kind = kindAt(elapsed);

  const scale = sampleNumber(elapsed, SCALE_STOPS);
  // 落水后由「最低点贴住海面」反解质心。
  // 落水反解：用鹰静止点云的最低点。点云现在不含姿态，
  // 因此这里直接取缓存的 maxY（归一化后的包围盒下沿）。
  const settled = creatureCloud('eagle', layout.pointCount);
  const landedY = restOnWaterY(settled.maxY, layout.seaLine, layout, scale);
  const settle = smoothstep(12100, 12800, elapsed);
  const y = elapsed >= 12100 ? lerp(here.y, landedY, settle) : here.y;

  const subject: SubjectTransform = {
    x: here.x,
    y,
    scale,
    rotation: pitchAt(elapsed),
    bank: bankAt(elapsed),
    wave,
    flow: elapsed / 1000,
    looseness: sampleNumber(elapsed, LOOSE_STOPS),
    morph: morphAt(elapsed),
  };

  const velocity = {
    x: (next.x - here.x) * 25,
    y: (next.y - here.y) * 25,
  };

  // 形变中段炸散：幅度保守，形体始终可辨。
  const morphPeak = bump(elapsed, 5400, 7400);
  const scatter = morphPeak * 0.3 * power;

  const sea = {
    line: layout.seaLine,
    ripple: elapsed / 1400,
    shimmer: 0.35 + 0.4 * smoothstep(0, 1400, elapsed) + 0.25 * bump(elapsed, 11600, 13000),
  };

  // 光晕：只在形变与落水两处起，形变那次最强，用来承担「形变的不合理」。
  const flare = Math.min(1, morphPeak * 1 + bump(elapsed, 11600, 13000) * 0.55);

  const exposure = smoothstep(0, 800, elapsed);
  const overlay = smoothstep(12300, 13000, elapsed);

  const bursts: SplashBurst[] = [];
  for (const burst of BURSTS) {
    if (elapsed < burst.at) continue;
    const age = segmentProgress(elapsed, burst.at, burst.at + burst.duration);
    if (age >= 1) continue;
    bursts.push({
      x: burst.x,
      y: burst.y > 0 ? burst.y : layout.seaLine / layout.height,
      strength: burst.strength * power,
      age,
      seed: burst.seed,
    });
  }

  return {
    elapsedMs: elapsed,
    phase: phase.id,
    phaseProgress,
    done,
    morph: morphAt(elapsed),
    kind,
    scatter,
    subject,
    velocity,
    sea,
    flare: clamp01(flare * power),
    exposure,
    overlay,
    bursts,
  };
}

/** 终态帧：用于定格，不启动任何循环。 */
export function terminalFrame(layout: SceneLayout): SceneFrame {
  return buildFrame(SCENE_DURATION_MS, layout);
}

/** 供调试与测试显示的时间码（如 `00:04.320`）。 */
export function formatTimecode(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const seconds = Math.floor(total / 1000);
  const millis = total % 1000;
  return `00:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/** 视口归一化 y → CSS 像素。 */
export function ratioToPixelsY(ratio: number, layout: SceneLayout): number {
  return toPixelsY(ratio, layout);
}

/** 导出轨迹控制点，供调试与文档引用。 */
export const PATH_CONTROL_POINTS = PATH_STOPS;
