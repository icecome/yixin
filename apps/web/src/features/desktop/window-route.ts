/**
 * 路由 ↔ 窗口的投影。
 *
 * ═══ 为什么是「投影」而不是「同步」═══
 * URL 是唯一真源（`docs/05-desktop/01` §6.1）。本模块只回答两个问题：
 *   1) 这个 pathname 属于哪个窗口？→ {@link windowForPath}
 *   2) 这个窗口该显示什么标题？→ {@link titleForPath}
 * 组件拿结果去 store 里 open / activate，不做反向写入。
 * 这样「刷新页面」只需要重放一次投影，「关闭窗口」只需要 navigate 到 `/`，
 * 两条路径都不会产生「URL 与窗口状态各说各话」的分叉。
 *
 * ═══ 为什么窗口粒度按「应用」而不是按「路由」═══
 * 查信（`/find`）命中后会进入 `/letter/:letterNo`。若按路由建窗口，
 * 用户会看到「查信窗口」消失、凭空冒出一个「信件详情窗口」，层级跳动且无从返回。
 * 因此 `/find` 与 `/letter/:no` 归到同一个 `find` 窗口，内容在窗口内切换。
 * 寄出后的 `/sent/:no` 同理归到 `compose` 窗口。
 */

/** 窗口 id（= 应用 key）。 */
export type WindowAppId = 'compose' | 'find' | 'inbox' | 'profile';

/** 一个 pathname 解析出的窗口信息。 */
export interface WindowRoute {
  id: WindowAppId;
  /** 标题栏文案。 */
  title: string;
}

/** 路由与窗口的匹配表。顺序即优先级，先命中先返回。 */
const ROUTE_TABLE: ReadonlyArray<{
  pattern: RegExp;
  id: WindowAppId;
  title: string;
}> = [
  { pattern: /^\/compose$/, id: 'compose', title: '写信' },
  { pattern: /^\/sent\/[^/]+$/, id: 'compose', title: '已寄出' },
  { pattern: /^\/find$/, id: 'find', title: '查信' },
  { pattern: /^\/letter\/[^/]+$/, id: 'find', title: '信件详情' },
  { pattern: /^\/inbox$/, id: 'inbox', title: '信箱' },
  { pattern: /^\/mailbox$/, id: 'inbox', title: '信箱' },
  { pattern: /^\/profile$/, id: 'profile', title: '身份' },
];

/**
 * 解析 pathname 对应的窗口。
 *
 * @param pathname 例如 `/compose`、`/letter/YX-20261210-A7K9`
 * @returns 窗口信息；`/` 或未知路由返回 null（表示应显示桌面、不打开窗口）
 */
export function windowForPath(pathname: string): WindowRoute | null {
  // 去掉尾部斜杠与查询串，统一成最小形式再匹配
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  for (const entry of ROUTE_TABLE) {
    if (entry.pattern.test(normalized)) {
      return { id: entry.id, title: entry.title };
    }
  }
  return null;
}

/**
 * 该窗口是否属于「旧状态机路由」。
 *
 * `/letters/:id`、`/letters/:id/edit`、`/seal/:id` 保留 URL 兼容但不在窗口化范围内
 * （`01-形态与信息架构.md` §4.3：可从链接进入，但不从桌面启动）。
 * 它们返回 true 时应走全屏应用视图而不是窗口。
 */
export function isLegacyPath(pathname: string): boolean {
  return /^\/(letters|seal)\//.test(pathname);
}

/**
 * 由路由推导出的窗口 id 集合是否发生变化。
 *
 * 用于「多窗口并存」判定：桌面窗口化下同时开着写信与查信是常态，
 * 因此这里不做「只保留一个窗口」的裁剪，只报告当前激活的是哪个。
 */
export function activeAppForPath(pathname: string): WindowAppId | null {
  return windowForPath(pathname)?.id ?? null;
}
