/**
 * 桌面面板契约：应用清单、书签、图标与布局。
 *
 * 这个文件是前后端唯一真值：前端拿它渲染桌面，后端拿它校验入参。
 * 关键设计是 placement 单份数据 —— 「钉到桌面」只改一个字段，
 * 不复制行、不建关联表，因此不存在「桌面副本与菜单副本不同步」这类缺陷。
 */

/** 内置应用的稳定 key。新增内置应用时只改这里与 BUILTIN_APP_ROUTES。 */
export const BUILTIN_APP_KEYS = ['compose', 'find', 'inbox', 'profile'] as const;

export type BuiltinAppKey = (typeof BUILTIN_APP_KEYS)[number];

/** 内置应用的路由。与 apps/web/src/features/desktop/builtin-apps.ts 保持一致。 */
export const BUILTIN_APP_ROUTES: Record<BuiltinAppKey, string> = {
  compose: '/compose',
  find: '/find',
  inbox: '/inbox',
  profile: '/profile',
};

/** 访客可用的内置应用。访客是「不保存数据的用户」，判据是是否依赖已保存的个人数据。 */
export const GUEST_APP_KEYS: readonly BuiltinAppKey[] = ['compose', 'find'];

/** 面板项类型。folder 本期只占位，不渲染。 */
export type PanelItemKind = 'builtin' | 'link' | 'folder';

/** 面板项位置。dock 本期由前端固定生成，不从数据库读。 */
export type PanelPlacement = 'desktop' | 'menu' | 'dock';

/** 图标来源。auto 表示「按 target 的 host 走 favicon 路线，但默认不自动抓取」。 */
export type PanelIconMode = 'auto' | 'preset' | 'favicon' | 'upload' | 'letter';

/** 面板项的服务端视图。 */
export interface PanelItem {
  id: string;
  ownerId: string;
  kind: PanelItemKind;
  title: string;
  /** 内置应用为路由，书签为完整 URL（已经过 normalizePanelUrl 归一）。 */
  target: string;
  placement: PanelPlacement;
  sort: number;
  iconId: string | null;
  iconMode: PanelIconMode;
  /** 图标可访问 URL；null 表示走字母回退。 */
  iconUrl: string | null;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 列表响应。 */
export interface PanelItemListResponse {
  items: PanelItem[];
  /** 服务端当前的面板项总数，用于前端判断是否接近上限。 */
  total: number;
}

/** 创建入参。kind 为 builtin 时 target 必须是 BUILTIN_APP_ROUTES 中的值。 */
export interface CreatePanelItemRequest {
  kind: Extract<PanelItemKind, 'link'>;
  title: string;
  target: string;
  placement?: PanelPlacement;
  iconMode?: PanelIconMode;
}

/** 更新入参。所有字段可选，只传要改的。 */
export interface UpdatePanelItemRequest {
  title?: string;
  target?: string;
  placement?: PanelPlacement;
  hidden?: boolean;
  iconMode?: PanelIconMode;
  iconId?: string | null;
}

/** 重排入参：一次提交整个位置下的顺序，避免逐项 PATCH 的中间态。 */
export interface ReorderPanelItemsRequest {
  placement: Extract<PanelPlacement, 'desktop' | 'menu'>;
  /** 按目标顺序排列的面板项 id。服务端按数组下标写 sort。 */
  orderedIds: string[];
}

/** 布局视图。 */
export interface PanelLayout {
  ownerId: string;
  view: 'desktop' | 'list';
  /** 用户手动指定的列数；null 表示由 CSS 自动计算。 */
  columns: number | null;
  updatedAt: string;
}

export interface UpdatePanelLayoutRequest {
  view?: 'desktop' | 'list';
  columns?: number | null;
}

/** 图标上传响应。 */
export interface PanelIconUploadResponse {
  iconId: string;
  iconUrl: string;
  width: number;
  height: number;
}

/** URL 最大长度。超过直接拒绝，避免把超长字符串写进数据库。 */
export const MAX_URL_LENGTH = 2048;

/** 允许的协议。只收 http 与 https。 */
export const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * 归一化并校验面板项 URL。
 *
 * 返回归一后的字符串（new URL 的 toString 结果），不合法返回 null。
 * 写入与渲染各跑一次：写入时挡住脏数据进库，渲染时挡住库里的历史脏数据
 * 被塞进 <a href> —— javascript: 协议在点击时执行，只在写入侧校验不够。
 *
 * 拒绝清单：空串 / 超长 / 非 http(s) / 解析失败 / host 为空。
 * 不拒绝：非默认端口、userinfo、query、hash、国际化域名（由 URL 构造器归一）。
 */
export function normalizePanelUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return null;
  }
  if (parsed.hostname.length === 0) {
    return null;
  }
  return parsed.toString();
}

/** 从 URL 取 host，用于启动菜单的按域名搜索。取不到时返回空串。 */
export function panelHostOf(raw: string): string {
  const normalized = normalizePanelUrl(raw);
  if (normalized === null) return '';
  try {
    return new URL(normalized).hostname;
  } catch {
    return '';
  }
}
