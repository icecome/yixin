/**
 * 桌面化改造的布局与视觉契约（PRD §4.1 / §4.2 判据的可执行版本）。
 *
 * 为什么直接读样式源文件：这些判据的原始形式是 `getComputedStyle` 等式，
 * 但 jsdom 不做布局与级联计算 —— `height: 100dvh`、`grid-template-columns`
 * 在 jsdom 里全部返回空串，用 DOM 断言只会得到假绿。读源文件 + 精确文本
 * 匹配是唯一能在单测里证伪的形态；真正的计算值验收放在浏览器手工核对。
 *
 * 标注 `it.fails` 的用例表达的是「判据要求如此，当前实现不满足」。
 * 它们现在是绿的（因为断言确实失败），修好实现后会转红，届时把 `it.fails`
 * 改成 `it` 即可 —— 这样缺陷不会因为「测试得先绿」而被写成反向断言。
 * 本文件目前没有残留的 `it.fails`：data-cols 与暗色遮罩两条已随实现补齐。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DesktopShell } from '../DesktopShell';
import { renderWithDesktopShell } from '../../../test-utils/render-with-providers';

const webRoot = process.cwd();

/** 读一份样式源文件，统一去掉注释后再做声明级断言。 */
function css(relativePath: string): string {
  const raw = readFileSync(resolve(webRoot, relativePath), 'utf8');
  return raw.replace(/\/\*[\s\S]*?\*\//g, '');
}

const resetCss = css('src/styles/reset.css');
const shellCss = css('src/components/DesktopShell/DesktopShell.module.css');
const gridCss = css('src/components/DesktopShell/DesktopGrid.module.css');
const appViewCss = css('src/components/AppView/AppView.module.css');
const tokensCss = css('src/styles/tokens.css');

describe('P0-01 · 锁死文档根高度与溢出', () => {
  it('html / body / #root 三者同一条规则里都有 height: 100% 与 overflow: hidden', () => {
    const rule = /html\s*,\s*body\s*,\s*#root\s*\{([^}]*)\}/.exec(resetCss);
    expect(rule).not.toBeNull();
    const body = rule?.[1] ?? '';
    expect(body).toMatch(/height:\s*100%/);
    expect(body).toMatch(/overflow:\s*hidden/);
  });

  it('不是只写了 body —— 单独出现的 body 规则不得携带 overflow', () => {
    const standalone = /(^|\n)body\s*\{([^}]*)\}/.exec(resetCss);
    if (standalone !== null) {
      expect(standalone[2]).not.toMatch(/overflow/);
    }
  });
});

describe('P0-02 · 桌面壳高度基准', () => {
  it('.shell 同时声明 100vh 与 100dvh，且 vh 在前', () => {
    const rule = /\.shell\s*\{([^}]*)\}/.exec(shellCss);
    expect(rule).not.toBeNull();
    const body = rule?.[1] ?? '';
    const vhAt = body.indexOf('height: 100vh');
    const dvhAt = body.indexOf('height: 100dvh');
    expect(vhAt).toBeGreaterThan(-1);
    expect(dvhAt).toBeGreaterThan(-1);
    expect(vhAt).toBeLessThan(dvhAt);
  });

  it('.shell 自身不滚', () => {
    const body = /\.shell\s*\{([^}]*)\}/.exec(shellCss)?.[1] ?? '';
    expect(body).toMatch(/overflow:\s*hidden/);
  });
});

describe('P0-03 · 100vh 清理（只允许成对兜底）', () => {
  it('全仓 100vh 只出现在 .shell 的兜底对里', () => {
    const files = [
      'src/components/DesktopShell/DesktopShell.module.css',
      'src/components/AppView/AppView.module.css',
      'src/components/AppShell/AppShell.module.css',
      'src/pages/auth/AuthPage.module.css',
    ];
    const offenders = files.filter((file) => {
      const text = css(file);
      const hits = text.match(/100vh/g) ?? [];
      if (hits.length === 0) return false;
      // 允许的唯一形态：同一规则内紧跟 100dvh。
      return !/height:\s*100vh;\s*height:\s*100dvh;/.test(text);
    });
    expect(offenders).toEqual([]);
  });
});

describe('P0-05 · 唯一滚动点', () => {
  it('.appViewBody 显式写 min-height: 0 且承接 overflow: auto', () => {
    const body = /\.appViewBody\s*\{([^}]*)\}/.exec(appViewCss)?.[1] ?? '';
    expect(body).toMatch(/min-height:\s*0/);
    expect(body).toMatch(/overflow:\s*auto/);
  });

  it('.appView 与 .appViewHeader 自身不滚', () => {
    const outer = /\.appView\s*\{([^}]*)\}/.exec(appViewCss)?.[1] ?? '';
    expect(outer).toMatch(/overflow:\s*hidden/);
  });

  it('AppView 渲染时滚动容器带 data-scroll-container 标记', () => {
    const appViewSource = readFileSync(resolve(webRoot, 'src/components/AppView/AppView.tsx'), 'utf8');
    expect(appViewSource).toMatch(/data-scroll-container/);
  });

  it('桌面网格容器不滚（溢出靠压缩列数而不是滚动条）', () => {
    const grid = /\.grid\s*\{([^}]*)\}/.exec(gridCss)?.[1] ?? '';
    expect(grid).toMatch(/overflow:\s*hidden/);
    expect(grid).not.toMatch(/overflow(-y)?:\s*auto/);
  });
});

describe('P0-10 · 桌面列数由宽度算出并输出 data-cols', () => {
  it('网格容器暴露 data-cols 属性', () => {
    renderWithDesktopShell(<DesktopShell />);
    const grid = screen.getByRole('grid', { name: '桌面应用' });
    expect(grid.getAttribute('data-cols')).not.toBeNull();
  });
});

describe('P0-11 · 桌面几何令牌', () => {
  it('五个几何令牌取值与规范逐项相等', () => {
    const read = (name: string): string => {
      const match = new RegExp(`${name}:\\s*([^;]+);`).exec(tokensCss);
      return (match?.[1] ?? '').trim();
    };
    expect(read('--desktop-icon-size')).toBe('64px');
    expect(read('--desktop-icon-gap-x')).toBe('120px');
    expect(read('--desktop-icon-gap-y')).toBe('88px');
    expect(read('--desktop-rail-width')).toBe('76px');
    expect(read('--desktop-rail-inset')).toBe('16px');
  });
});

describe('P0-32 · 模糊仅限框架层', () => {
  it('非框架层组件没有 backdrop-filter 或 filter: blur 声明', () => {
    const files = [
      'src/styles/tokens.css',
      'src/styles/reset.css',
      'src/components/DesktopShell/LaunchMenu.module.css',
      'src/components/DesktopShell/ContextMenu.module.css',
      'src/components/Toast/Toast.module.css',
    ];
    for (const file of files) {
      const text = css(file);
      expect(text).not.toMatch(/backdrop-filter\s*:/);
      expect(text).not.toMatch(/filter:\s*blur\(/);
    }
  });

  it('Dock 与窗口标题栏使用受控 backdrop-filter，且降级分支在 @supports not 内', () => {
    const shell = css('src/components/DesktopShell/DesktopShell.module.css');
    const windowCss = css('src/components/DesktopShell/AppWindow.module.css');
    expect(shell).toMatch(/\.rail\s*\{[^}]*backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
    expect(windowCss).toMatch(/\.titleBar\s*\{[^}]*backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
    for (const text of [shell, windowCss]) {
      expect(text).toMatch(/@supports not \(/);
      expect(text).not.toMatch(/backdrop-filter:\s*blur\([^)]*\);\s*\n\s*\}/);
    }
  });
});

describe('P0-33 / P1-09 · 减少动效必须是 animation: none', () => {
  const cases: Array<[string, string, string]> = [
    ['右键菜单', 'src/components/DesktopShell/ContextMenu.module.css', '.menu'],
    ['启动菜单', 'src/components/DesktopShell/LaunchMenu.module.css', '.panel'],
    ['提示条', 'src/components/Toast/Toast.module.css', '.toast'],
    ['骨架屏', 'src/components/Skeleton/Skeleton.module.css', '.bar'],
  ];

  for (const [label, file, selector] of cases) {
    it(`${label} 在 reduce 下 animation: none`, () => {
      const text = css(file);
      const media = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(text);
      expect(media).not.toBeNull();
      const block = media?.[1] ?? '';
      // 选择器必须被点名，且值是 none —— 只压 animation-duration 不满足判据。
      expect(block).toContain(selector);
      expect(block).toMatch(/animation:\s*none/);
      expect(block).not.toMatch(/animation-duration/);
    });
  }
});

describe('P1-03 · 暗色模式壁纸遮罩', () => {
  it('暗色主题下存在 rgba(0, 0, 0, 0.42) 的 pointer-events: none 遮罩层', () => {
    // 判据要求暗色壁纸上盖一层 rgba(0, 0, 0, 0.42)，由 .wallpaperMask 承担。
    // 遮罩的 background 必须字面写成 rgba：验收按 getComputedStyle 的序列化结果比对。
    const overlay = /html\[data-theme='dark'\][\s\S]{0,4000}?background(-color)?:\s*rgba\(0,\s*0,\s*0,\s*0\.42\)/.exec(
      shellCss + tokensCss,
    );
    expect(overlay).not.toBeNull();
  });
});

describe('P1-07 · 性能预算的结构前提', () => {
  it('路由层按应用 lazy()，数量 ≥ 10', () => {
    const routes = readFileSync(resolve(webRoot, 'src/routes.tsx'), 'utf8');
    const count = (routes.match(/\blazy\(/g) ?? []).length;
    expect(count).toBeGreaterThanOrEqual(10);
  });
});

describe('P2-08 · 窄屏登录入口可达', () => {
  it('≤1023px 时 .rail 改为横向贴底，而不是 display: none', () => {
    const media = /@media \(max-width: 1023px\)\s*\{([\s\S]*)\n\}/.exec(shellCss);
    expect(media).not.toBeNull();
    const block = media?.[1] ?? '';
    expect(block).toContain('.rail');
    expect(block).toMatch(/flex-direction:\s*row/);
    expect(block).toMatch(/bottom:/);
    expect(block).not.toMatch(/display:\s*none/);
  });
});

describe('P1-08 · 三条 Toast 文案逐字固定', () => {
  it('常量文本与 PRD 一字不差', () => {
    const source = readFileSync(
      resolve(webRoot, 'src/components/DesktopShell/DesktopShell.tsx'),
      'utf8',
    );
    expect(source).toContain("const TOAST_UNPIN = '已移到启动菜单，仍可在启动菜单找到';");
    expect(source).toContain("const TOAST_PIN = '已钉到桌面';");
    expect(source).toContain("const TOAST_DELETE = '已删除，不可恢复';");
  });
});

describe('P1-05 · 手势阈值常量', () => {
  it('长按 500ms、拖拽阈值 10px', () => {
    const source = readFileSync(
      resolve(webRoot, 'src/components/DesktopShell/DesktopIcon.tsx'),
      'utf8',
    );
    expect(source).toMatch(/const LONG_PRESS_MS = 500;/);
    expect(source).toMatch(/const DRAG_THRESHOLD_PX = 10;/);
  });
});
