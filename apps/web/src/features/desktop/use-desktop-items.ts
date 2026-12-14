/**
 * 桌面项的唯一来源。
 *
 * 组件只消费结果，不自己判断登录态：访客态在这里一次性过滤掉需要个人数据的
 * 应用（信箱 / 身份），下游拿到的就是最终列表。之所以不在组件里写
 * `if (authenticated)`，是因为「哪些应用需要登录」是产品规则，应当只有一处
 * 定义，否则新增应用时必然漏改，且访客态的图标会先渲染再被隐藏——
 * 那会让文本抓取与端到端断言看到不该出现的内容。
 *
 * 书签（面板项）与内置应用在这里合并成同一种形状，id 规则固定为
 * `builtin:<key>` / `link:<panelItemId>`：桌面网格、启动菜单、右键菜单三处
 * 都按同一个字符串定位，出现第二种拼法就会出现「菜单能删、桌面删不掉」。
 *
 * 访客不请求面板数据：`usePanelItems(enabled)` 传登录态，`enabled: false` 时
 * react-query 不发请求，`data` 为 `undefined`，合并结果自然只剩内置应用。
 * 这不是「禁用图标」，是「不渲染」——PRD P0-07 要的是后者。
 */
import { useMemo } from 'react';

import type { PanelItem } from '@chisu/shared-types';

import { usePanelItems } from './panel-api';
import { visibleApps, type BuiltinApp } from './builtin-apps';
import { useIsAuthenticated } from '../session/use-session';

/** 桌面上的一个可启动项。内置应用与用户书签统一成这个形状。 */
export interface DesktopItem {
  /** 稳定 id：内置应用用 `builtin:<key>`，书签用 `link:<panelItemId>`。 */
  id: string;
  title: string;
  /** 启动目标：内置应用是路由，书签是外链。 */
  target: string;
  /** 内置应用为 true，书签为 false。 */
  builtin: boolean;
  /** 图标路径（内置应用）或图标 URL（书签），无图标时为 null 走字母回退。 */
  icon: string | null;
  /**
   * 对应的服务端面板项 id；内置应用为 null。
   *
   * 不从 `id` 里切字符串反推：`link:` 前缀是渲染层约定，改成别的拼法时
   * 所有写操作都会静默打到错误的主键上。
   */
  panelId: string | null;
  /** 服务端标记为隐藏。隐藏只影响桌面网格，不影响启动菜单。 */
  hidden: boolean;
}

export interface DesktopItems {
  /**
   * 登录态。
   *
   * 挂在返回值上而不是让消费方各自调 `useIsAuthenticated`：
   * 访客态判定必须只有一处，否则「过滤了哪些应用」与「显示了什么状态文案」
   * 会出现两套口径。消费方读这个字段，不再反推。
   */
  authenticated: boolean;
  /** 桌面网格上的项，已按 placement 过滤并按 sort 排序。 */
  desktop: readonly DesktopItem[];
  /** 启动菜单的全量项（内置 + 全部未隐藏书签）。 */
  menu: readonly DesktopItem[];
  /** 竖栏底部系统入口，与桌面项无关。 */
  dock: readonly DesktopItem[];
}

/**
 * 把内置应用映射成桌面项。
 *
 * id 规则与 `data-item-id` 一致，焦点归位时按同一个字符串定位，
 * 因此这里不能出现第二种拼法。
 */
function toDesktopItem(app: BuiltinApp): DesktopItem {
  return {
    id: `builtin:${app.key}`,
    title: app.title,
    target: app.route,
    builtin: true,
    icon: app.iconPath,
    panelId: null,
    hidden: false,
  };
}

/**
 * 把面板项映射成桌面项。
 *
 * `iconUrl` 为 null 时走字母回退，因此这里不做任何兜底图标——凭空造一个
 * favicon URL 会在打开桌面时向目标站发请求，正是设计里明确排除的隐私路径。
 */
function toLinkItem(row: PanelItem): DesktopItem {
  return {
    id: `link:${row.id}`,
    title: row.title,
    target: row.target,
    builtin: false,
    icon: row.iconUrl,
    panelId: row.id,
    hidden: row.hidden,
  };
}

/**
 * 桌面项的唯一来源。
 *
 * 访客态过滤在 `visibleApps` 里完成，本 hook 只做形状转换与分组，
 * 不再重复判断登录态。
 */
export function useDesktopItems(): DesktopItems {
  const authenticated = useIsAuthenticated();
  const panelQuery = usePanelItems(authenticated);
  const rows = panelQuery.data?.items;

  return useMemo<DesktopItems>(() => {
    const builtins: DesktopItem[] = visibleApps(authenticated).map(toDesktopItem);

    // 隐藏只作用于桌面网格：数据仍在库里，启动菜单必须继续列出它。
    // 若两处一起过滤，用户点完「隐藏」就再也找不到入口，动作变成不可逆。
    const links: PanelItem[] = rows ?? [];

    // 服务端按 (placement, sort) 排过序，这里不再重排：再排一次会引入
    // 第二套排序口径，拖拽后的顺序就容易和刷新后的顺序不一致。
    const desktop: DesktopItem[] = builtins.slice();
    for (const row of links) {
      if (row.placement !== 'desktop' || row.hidden) continue;
      desktop.push(toLinkItem(row));
    }

    return {
      authenticated,
      desktop,
      menu: [...builtins, ...links.map(toLinkItem)],
      dock: [
        {
          id: 'dock:account',
          title: authenticated ? '身份设置' : '登录',
          target: authenticated ? '/profile' : '/login',
          builtin: true,
          icon: null,
          panelId: null,
          hidden: false,
        },
      ],
    };
  }, [authenticated, rows]);
}
