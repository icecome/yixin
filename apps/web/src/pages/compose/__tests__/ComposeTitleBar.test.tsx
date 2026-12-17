/**
 * 写信窗口标题栏动作通道的回归测试：写作 / 预览切换必须随 state 刷新。
 *
 * 缺陷：ComposePage 用 `registerWindowAction({ render: () => modeTabs })` 只注册一次，
 * 闭包捕获了首帧的 mode，标题栏里的 tab 永远高亮「写作」，点「预览」不生效。
 * 修法：render 读 ref 里的最新节点。
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetWindowActions } from '../../../features/desktop/window-actions';
import { useWindowStore } from '../../../features/desktop/window-store';
import { WindowLayer } from '../../../components/DesktopShell/WindowLayer';
import { ComposePage } from '../ComposePage';
import { renderWithProviders } from '../../../test-utils/render-with-providers';

/** 把 WindowLayer 和 ComposePage 一起挂起来：页面注册动作，标题栏承接。 */
function renderHosted(): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    [
      {
        path: '/compose',
        element: (
          <>
            <WindowLayer>{(windowId) => (windowId === 'compose' ? <ComposePage /> : null)}</WindowLayer>
          </>
        ),
      },
    ],
    '/compose',
  );
}

afterEach(() => {
  resetWindowActions();
  useWindowStore.setState({ windows: {}, activeId: null, nextZ: 1 });
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('写信页 · 窗口标题栏的写作 / 预览切换', () => {
  it('点标题栏「预览」后预览区可见、写作区隐藏，再点「写作」回来', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );
    const { container } = renderHosted();

    // WindowLayer 按当前 pathname 打开 compose 窗口（effect 内 open + claim host）；等标题栏 tablist
    await screen.findByRole('tablist', { name: '编辑模式' });
    await act(async () => {
      await Promise.resolve();
    });

    const writeBody = container.querySelector('[data-mobile-pane]') as HTMLElement;
    expect(writeBody.hidden).toBe(false);

    const barTab = screen.getByRole('tab', { name: '预览' });
    await act(async () => {
      fireEvent.click(barTab);
    });

    // 标题栏只有一组「写作 / 预览」tab（AppWindow 承接页面的 windowActions 通道）：
    // 切到预览后「预览」tab 高亮，写作区 hidden、预览区可见；「写作」tab 仍在原位可点回。
    expect(screen.getAllByRole('tab', { name: '预览' })).toHaveLength(1);
    const previewTab = screen.getByRole('tab', { name: '预览' });
    expect(previewTab.getAttribute('aria-selected')).toBe('true');
    const writeTab = screen.getByRole('tab', { name: '写作' });
    expect(writeTab.getAttribute('aria-selected')).toBe('false');
    expect(writeTab.closest('[hidden]')).toBeNull();
    expect(writeBody.hidden).toBe(true);
    const preview = container.querySelector('[class*="previewBody"]') as HTMLElement;
    expect(preview.hidden).toBe(false);

    await act(async () => {
      fireEvent.click(writeTab);
    });
    expect(screen.getByRole('tab', { name: '写作' }).getAttribute('aria-selected')).toBe('true');
    expect(writeBody.hidden).toBe(false);
  });

  it('写作态与预览态：新建 → 格式 → 写作/预览 始终在窗口标题栏右段同一位置，预览态只在末位多一个寄出', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );
    const { container } = renderHosted();
    await screen.findByRole('tablist', { name: '编辑模式' });
    await act(async () => {
      await Promise.resolve();
    });

    // 折叠按钮在窗口顶部左段（全页只此一处），左栏卡片内不再重复
    const navSide = container.querySelector('aside[aria-label="收件人文件夹"]') as HTMLElement;
    expect(navSide).not.toBeNull();
    const navToggle = document.querySelector(
      'header [data-window-slot="leading"] button[aria-label="收起收件人文件夹"]',
    ) as HTMLElement;
    expect(navToggle).not.toBeNull();
    expect(screen.getAllByRole('button', { name: '收起收件人文件夹' })).toHaveLength(1);
    expect(navSide.querySelector('button[aria-label="收起收件人文件夹"]')).toBeNull();

    const readLabels = (node: Element): string[] =>
      Array.from(node.querySelectorAll('button')).map((b) =>
        (b.getAttribute('aria-label') ?? b.textContent ?? '').trim(),
      );

    // 写作态：工具条挂在窗口标题栏右段（全页只此一处，正文列里不再有第二份）
    const topbar = document.querySelector(
      'header [data-window-slot="trailing"] [data-compose-topbar]',
    ) as HTMLElement;
    expect(topbar).not.toBeNull();
    expect(container.querySelectorAll('[data-compose-topbar]')).toHaveLength(1);
    expect(readLabels(topbar)).toEqual(['新建便签', '格式', '写作', '预览']);
    // 正文列里没有重复的新建 / 格式 / tab
    const editorColumn = container.querySelector('[class*="editorColumn"]') as HTMLElement;
    expect(editorColumn.querySelectorAll('button')).toHaveLength(0);

    // 预览态：同一容器、同一前四项顺序，寄出追加在末位 —— 前面三个控件不挪位
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: '预览' }));
    });
    const previewLabels = readLabels(topbar);
    expect(previewLabels.slice(0, 4)).toEqual(['新建便签', '格式', '写作', '预览']);
    expect(previewLabels.slice(-1)).toEqual(['寄出这封信']);
    expect(container.querySelectorAll('[data-compose-topbar]')).toHaveLength(1);
  });
});
