/**
 * 动效策略：决定「以什么强度播放」。
 *
 * 这里**没有**「不播放」这个档位。首页完全由动画承担展示，
 * 一旦允许「不播放」，页面就只剩一片空白；更糟的是，
 * 一旦把「不播放」持久化到 localStorage，用户就再也看不到动画了。
 * 上一轮实现过这个按钮，结果是点一次就永久停住 —— 因此本轮删掉。
 *
 * 现在只区分：
 * - `full`：系统未要求减少动态，正常播放；
 * - `calm`：系统要求减少动态，仍然完整播放，但放慢并降低幅度。
 *
 * 具体取舍与浏览器限制见文档 `docs/04-reviews/首页鲲鹏动画-方案与DEMO实现.md` 第 6 节。
 */

/** 播放档位。 */
export type MotionMode =
  /** 完整动效：正常速度、正常幅度。 */
  | 'full'
  /** 减弱动效：放慢、降低炸散与光晕，但叙事完整、终态一致。 */
  | 'calm';

/** 系统是否要求减少动态效果。 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 解析最终档位。
 *
 * 系统要求减少动态时降到 calm，而不是取消播放 —— 这是
 * 「必须播放」与「尊重设置」之间的取舍点，改这里即可切换策略。
 */
export function resolveMotionMode(reduced: boolean): MotionMode {
  return reduced ? 'calm' : 'full';
}

/** 档位对应的时间倍率：calm 放慢到 1.35 倍时长。 */
export function timeScaleFor(mode: MotionMode): number {
  return mode === 'calm' ? 1.35 : 1;
}

/**
 * 档位对应的幅度倍率。
 *
 * calm 下把炸散、光晕、水花压到 0.55，保留叙事但去掉刺眼的高频变化。
 * 两个档位的终态完全一致，因此「放慢播放」不会改变最终画面。
 */
export function intensityFor(mode: MotionMode): number {
  return mode === 'full' ? 1 : 0.55;
}

/** 系统偏好变化的订阅，返回取消函数。 */
export function observeReducedMotion(onChange: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const handler = (event: MediaQueryListEvent): void => onChange(event.matches);
  query.addEventListener('change', handler);
  return () => query.removeEventListener('change', handler);
}

/** 上一版遗留的存储键，值可能是 `'still'`。 */
const LEGACY_STILL_KEY = 'yixin-motion';

/**
 * 清掉上一版留下的「永久静止」标记。
 *
 * 上一版有个「减少动效」按钮会把 `still` 写进 localStorage，
 * 之后每次进首页都只画一帧终态、不启动循环 —— 表现就是
 * 「粒子云是静止的，看不到完整动画」。这个能力已经删除，
 * 但用户浏览器里的旧值还在，必须主动清掉，否则无法自愈。
 *
 * 只在挂载时调用一次，失败静默（隐私模式下 localStorage 不可写）。
 */
export function clearLegacyMotionPreference(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_STILL_KEY);
  } catch {
    // 隐私模式：不可写即无需清理
  }
}
