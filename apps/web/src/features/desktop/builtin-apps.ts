/**
 * 内置应用注册表（桌面与启动菜单的唯一真源）。
 *
 * 桌面化方案见 `docs/05-desktop/01-形态与信息架构.md` §4。
 * 新增内置应用时只改本文件，桌面与菜单自动跟随。
 */

/** 内置应用 key。 */
export type BuiltinAppKey = 'compose' | 'find' | 'inbox' | 'profile';

/** 单个内置应用的定义。 */
export interface BuiltinApp {
  key: BuiltinAppKey;
  /** 显示名。 */
  title: string;
  /** 启动路由。 */
  route: string;
  /**
   * 是否对访客开放。
   *
   * 判据是「是否依赖已保存的个人数据」，不是「功能权限」。
   * 写信与查信不依赖个人数据，访客可用；信箱与身份依赖，访客不可用。
   */
  guestVisible: boolean;
  /** 图标（内联 SVG path，24×24 视口）。 */
  iconPath: string;
}

/**
 * 全部内置应用。
 *
 * 顺序即桌面默认排列顺序。
 */
export const BUILTIN_APPS: readonly BuiltinApp[] = [
  {
    key: 'compose',
    title: '写信',
    route: '/compose',
    guestVisible: true,
    iconPath: 'M4 6h16v12H4z M4 6l8 6 8-6',
  },
  {
    key: 'find',
    title: '查信',
    route: '/find',
    guestVisible: true,
    iconPath: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M16.5 16.5L21 21',
  },
  {
    key: 'inbox',
    title: '信箱',
    route: '/inbox',
    guestVisible: false,
    iconPath: 'M3 5h18v14H3z M3 12h5l2 3h4l2-3h5',
  },
  {
    key: 'profile',
    title: '身份',
    route: '/profile',
    guestVisible: false,
    iconPath: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21c0-4 4-6 8-6s8 2 8 6',
  },
];

/**
 * 按登录态筛选桌面可见的应用。
 *
 * @param authenticated 是否已登录。
 * @returns 当前应出现在桌面上的应用列表。
 */
export function visibleApps(authenticated: boolean): readonly BuiltinApp[] {
  return authenticated ? BUILTIN_APPS : BUILTIN_APPS.filter((app) => app.guestVisible);
}
