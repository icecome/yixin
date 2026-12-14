/**
 * useMenuSearch 单测。
 *
 * 冻结两条匹配规则（`docs/05-desktop/01-形态与信息架构.md` §3.2）：
 * - 标题子串匹配，大小写不敏感，去首尾空白；
 * - URL host 子串匹配——用户记得 `github.com` 却忘了自己起的标题时靠它。
 *
 * 另外冻结两条边界：
 * - 空关键词返回全部，不返回空列表（菜单打开时不该是空的）；
 * - 内置应用的 `target` 是路由不是 URL，`panelHostOf` 对它返回空串，
 *   因此不能因为「host 匹配失败」把它排除掉。
 */
import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import type { DesktopItem } from '../use-desktop-items';
import { useMenuSearch } from '../use-menu-search';
import { renderWithDesktopShell } from '../../../test-utils/render-with-providers';

/** 造一个桌面项，只关心匹配相关的字段。 */
function item(overrides: Partial<DesktopItem> & { id: string }): DesktopItem {
  return {
    title: '示例',
    target: 'https://example.com/',
    builtin: false,
    icon: null,
    panelId: null,
    hidden: false,
    ...overrides,
  };
}

const ITEMS: readonly DesktopItem[] = [
  item({ id: 'builtin:compose', title: '写信', target: '/compose', builtin: true }),
  item({ id: 'builtin:find', title: '查信', target: '/find', builtin: true }),
  item({
    id: 'link:gh',
    title: '代码托管',
    target: 'https://github.com/',
    panelId: 'gh',
  }),
  item({
    id: 'link:docs',
    title: 'GitHub 文档',
    target: 'https://docs.github.com/en',
    panelId: 'docs',
  }),
];

/** 把搜索结果渲染成 id 列表。 */
function SearchProbe({ keyword }: { keyword: string }): ReactElement {
  const groups = useMenuSearch(ITEMS, keyword);
  return (
    <div>
      <span data-testid="group-count">{String(groups.length)}</span>
      <span data-testid="group-title">{groups[0]?.title ?? ''}</span>
      <span data-testid="ids">{(groups[0]?.items ?? []).map((entry) => entry.id).join(',')}</span>
    </div>
  );
}

describe('useMenuSearch', () => {
  it('空关键词返回全部项，且只有一个「全部」分组', () => {
    renderWithDesktopShell(<SearchProbe keyword="" />);
    expect(screen.getByTestId('group-count').textContent).toBe('1');
    expect(screen.getByTestId('group-title').textContent).toBe('全部');
    expect(screen.getByTestId('ids').textContent).toBe(
      'builtin:compose,builtin:find,link:gh,link:docs',
    );
  });

  it('纯空白关键词等同于空关键词', () => {
    renderWithDesktopShell(<SearchProbe keyword="   " />);
    expect(screen.getByTestId('ids').textContent).toBe(
      'builtin:compose,builtin:find,link:gh,link:docs',
    );
  });

  it('按标题子串匹配', () => {
    renderWithDesktopShell(<SearchProbe keyword="信" />);
    expect(screen.getByTestId('ids').textContent).toBe('builtin:compose,builtin:find');
  });

  it('标题匹配大小写不敏感', () => {
    renderWithDesktopShell(<SearchProbe keyword="github 文档" />);
    expect(screen.getByTestId('ids').textContent).toBe('link:docs');
  });

  it('按 URL host 子串匹配', () => {
    renderWithDesktopShell(<SearchProbe keyword="github.com" />);
    // link:docs 的 host 是 docs.github.com，包含 github.com 子串，因此两本书签都命中
    expect(screen.getByTestId('ids').textContent).toBe('link:gh,link:docs');
  });

  it('host 匹配不会命中内置应用', () => {
    renderWithDesktopShell(<SearchProbe keyword="compose" />);
    expect(screen.getByTestId('ids').textContent).toBe('');
  });

  it('无命中时分组仍在，只是项为空', () => {
    renderWithDesktopShell(<SearchProbe keyword="不存在的关键词" />);
    expect(screen.getByTestId('group-count').textContent).toBe('1');
    expect(screen.getByTestId('ids').textContent).toBe('');
  });
});
