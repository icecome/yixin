/**
 * 布局换算：把视口尺寸变成一个 `SceneLayout`。
 *
 * 所有尺寸都从视口比例推导，不写死像素。
 */
import type { SceneLayout } from './types';

/** 海平面在视口高度上的位置：0.72 让上半部留给天空与飞行弧线。 */
export const SEA_LINE_RATIO = 0.72;

/** 整只动物的点云总预算上下限。 */
const MIN_POINTS = 2600;
const MAX_POINTS = 7200;

/**
 * 按视口面积给**整只动物**的点云数量分级。
 *
 * 注意这是总量，不是单部件量：`renderer` 会按部件权重把它拆给 6 个部件。
 * 早期版本把这里当成单部件量，结果整只鲸只有 500 多个点，
 * 在屏幕上就是一层几乎看不见的碎屑 —— 这是「看不出是什么」的直接原因。
 */
export function pointBudget(width: number, height: number): number {
  const area = Math.max(1, width * height);
  const scaled = 4200 * Math.sqrt(area / 2_073_600);
  return Math.round(Math.max(MIN_POINTS, Math.min(MAX_POINTS, scaled)));
}

/**
 * 由视口尺寸推导布局。
 *
 * `unit` 是「形状空间 0..1 对应多少 CSS 像素」。
 * 取短边的 0.5：归一化后形体占满 0..1，乘 0.5 之后主体约占屏幕短边的一半，
 * 既看得清细节，又给飞行弧线留出空间。
 */
export function createLayout(width: number, height: number): SceneLayout {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const unit = Math.min(safeWidth, safeHeight) * 0.42;
  return {
    width: safeWidth,
    height: safeHeight,
    seaLine: safeHeight * SEA_LINE_RATIO,
    unit,
    pointCount: pointBudget(safeWidth, safeHeight),
  };
}
