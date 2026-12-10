/**
 * 场景公共类型。
 *
 * 坐标约定（两套，不要混用）：
 * - **形状空间**：0..1 的正方形盒，鲸/鹏的每个部件都定义在这里；
 * - **视口空间**：0..1 的视口归一化坐标。
 *
 * 与早期版本的关键差别：形体不是一组固定形状的叠加，而是由
 * `CreatureSpec` 参数程序化生成 —— 脊柱行波、尾鳍摆动、肢体摆动，
 * 每个时刻的轮廓都不同。形变就是这组参数从鲸插值到鹏。
 *
 * 所有逐帧状态都由 `buildFrame` 这个纯函数算出，渲染器只负责画。
 */

/** 分镜阶段标识，顺序即播放顺序。 */
export type ScenePhaseId =
  | 'sea'
  | 'whale-enter'
  | 'whale-gather'
  | 'morph'
  | 'peng-climb'
  | 'peng-apex'
  | 'peng-descend'
  | 'peng-land';

/** 视口相关的布局参数，只在尺寸变化时重算。 */
export interface SceneLayout {
  /** CSS 像素宽。 */
  width: number;
  /** CSS 像素高。 */
  height: number;
  /** 海平面 y（CSS 像素）。 */
  seaLine: number;
  /** 形状空间 0..1 映射到多少 CSS 像素。 */
  unit: number;
  /** 整只动物的点云目标点数。 */
  pointCount: number;
}

/** 二维点。 */
export interface Point {
  x: number;
  y: number;
}

/** 主体（鲸/鹏）的逐帧变换。 */
export interface SubjectTransform {
  /** 视口归一化 x。 */
  x: number;
  /** 视口归一化 y。 */
  y: number;
  /** 相对 `layout.unit` 的缩放。 */
  scale: number;
  /** 整体朝向（弧度）。形状默认头朝左，因此朝右需要加 PI。 */
  rotation: number;
  /** 滚转角（弧度），转弯时倾斜，叠加在 `rotation` 之上。 */
  bank: number;
  /**
   * 躯体行波相位（秒）。
   *
   * 与位移解耦：即使主体停住，这组相位也让躯体像水中波浪一样起伏。
   */
  wave: number;
  /** 粒子内部流动相位（秒）。 */
  flow: number;
  /** 云团松紧 0..1：0 = 紧实，1 = 松散到接近雾。 */
  looseness: number;
  /** 形变进度 0..1：0 = 鲸，1 = 鹏。 */
  morph: number;
}

/** 水面状态。 */
export interface SeaState {
  /** 海平面 y（CSS 像素）。 */
  line: number;
  /** 波纹相位（弧度）。 */
  ripple: number;
  /** 水面高光强度 0..1。 */
  shimmer: number;
}

/** 一次水花爆发。 */
export interface SplashBurst {
  /** 视口归一化 x。 */
  x: number;
  /** 视口归一化 y。 */
  y: number;
  /** 爆发强度 0..1。 */
  strength: number;
  /** 生命周期进度 0..1。 */
  age: number;
  /** 爆发编号，决定粒子分布的随机种子。 */
  seed: number;
}

/** 一帧的完整状态。 */
export interface SceneFrame {
  /** 已播放毫秒，已截断到 `SCENE_DURATION_MS`。 */
  elapsedMs: number;
  phase: ScenePhaseId;
  /** 当前阶段内进度 0..1。 */
  phaseProgress: number;
  /** 是否已播完（终态）。 */
  done: boolean;
  /** 形变进度 0..1：0 = 鲸，1 = 鹰。 */
  morph: number;
  /** 当前形体：形变过半后从鲸切到鹰。 */
  kind: 'whale' | 'eagle';
  /** 点云炸散幅度，0..1，中间态最大。 */
  scatter: number;
  subject: SubjectTransform;
  /** 主体速度（视口归一化 / 秒），用于拖影。 */
  velocity: Point;
  sea: SeaState;
  /** 全屏光晕 0..1。 */
  flare: number;
  /** 场景曝光 0..1，开场淡入用。 */
  exposure: number;
  /** 终态叠加层不透明度 0..1。 */
  overlay: number;
  /** 当前活跃的水花爆发。 */
  bursts: readonly SplashBurst[];
}
