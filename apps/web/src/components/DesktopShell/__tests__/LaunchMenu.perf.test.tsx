/**
 * 启动菜单搜索性能（PRD P0-17）。
 *
 * 判据是「从 input 事件到结果渲染完成 ≤ 100ms」。测的是重渲染而不是首帧：
 * 首帧包含整个菜单的挂载成本，与搜索无关；搜索的代价是「过滤 + 重排 300 个图标」，
 * 只有把计时夹在一次输入事件上，才能测出用户打字时真实感知的那一段。
 *
 * 关键词选「命中全部 300 项」而不是「命中 1 项」：后者几乎不渲染，
 * 数字好看但测不出问题，属于典型的假绿。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { DesktopItem } from '../../../features/desktop/use-desktop-items';
import { LaunchMenu } from '../LaunchMenu';

const ITEM_COUNT = 300;
const BUDGET_MS = 100;

/** 300 个书签，标题与 host 都带同一个词，便于构造「全命中」的最坏情况。 */
function manyItems(): readonly DesktopItem[] {
  return Array.from({ length: ITEM_COUNT }, (_unused, index) => ({
    id: `link:p_${index}`,
    title: `站点 ${index}`,
    target: `https://site-${index}.example.com/`,
    builtin: false,
    icon: null,
    panelId: `p_${index}`,
    hidden: false,
  }));
}

describe('LaunchMenu · P0-17 搜索性能', () => {
  it(`注入 ${ITEM_COUNT} 项后，一次输入的过滤与重渲染不超过 ${BUDGET_MS}ms`, () => {
    render(
      <LaunchMenu
        open
        items={manyItems()}
        onClose={vi.fn()}
        onActivate={vi.fn()}
        onMenu={vi.fn()}
      />,
    );

    const input = screen.getByRole('searchbox', { name: '搜索应用与书签' });

    // fireEvent 在 act 内同步跑完 React 的渲染，计时区间正好覆盖「过滤 + 重排 DOM」。
    const startedAt = performance.now();
    fireEvent.change(input, { target: { value: '站点' } });
    const elapsed = performance.now() - startedAt;

    // 先证明真的渲染了：否则「0ms」可能只是什么都没做。
    expect(screen.getAllByRole('gridcell')).toHaveLength(ITEM_COUNT);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });
});
