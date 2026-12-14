/**
 * 启动菜单的本地搜索。
 *
 * 只做标题子串与 URL host 子串匹配，不引拼音库（`docs/05-desktop/01-形态与信息架构.md` §3.2）：
 * 拼音方案要加 30–60KB，而中文标题通常较短，子串匹配已能覆盖大部分场景。
 *
 * 匹配是纯本地计算，不发请求：菜单打开时全量项已在内存里。
 * 因此这里用 `useMemo` 而不是 debounce —— 没有网络成本，防抖只会让输入变钝。
 */
import { useMemo } from 'react';

import { panelHostOf } from '@chisu/shared-types';

import type { DesktopItem } from './use-desktop-items';

export interface MenuGroup {
  /** 分组标题。第一版只有「全部」一个分组，用户自定义分组待后续。 */
  title: string;
  items: readonly DesktopItem[];
}

/** 关键词归一：去首尾空白、转小写。空串表示不过滤。 */
function normalizeKeyword(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * 判断一项是否命中关键词。
 *
 * host 匹配的用途是按域名找书签：用户记得 `github.com` 但忘了自己起的标题。
 * 内置应用的 target 是路由而不是 URL，`panelHostOf` 对它返回空串，只走标题匹配。
 */
function matches(item: DesktopItem, keyword: string): boolean {
  if (keyword.length === 0) return true;
  if (item.title.toLowerCase().includes(keyword)) return true;
  const host = panelHostOf(item.target);
  if (host.length === 0) return false;
  return host.toLowerCase().includes(keyword);
}

/**
 * 按关键词过滤全量项。
 *
 * 返回结构里保留分组外壳：即使只有一个分组，也让渲染端不必为「分组是否为空」
 * 写第二套分支，后续加分组时渲染代码不用改。
 */
export function useMenuSearch(items: readonly DesktopItem[], rawKeyword: string): MenuGroup[] {
  return useMemo<MenuGroup[]>(() => {
    const keyword = normalizeKeyword(rawKeyword);
    const matched = items.filter((item) => matches(item, keyword));
    return [{ title: '全部', items: matched }];
  }, [items, rawKeyword]);
}
