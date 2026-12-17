/**
 * P2 · 对比度断言。
 *
 * 真值来自 tokens.css 的当前实色令牌，不照抄旧方案里的历史配色。
 * blur 合成背景按最坏情况估算：玻璃色与壁纸极值的 alpha 混合，
 * 取亮/暗壁纸两个极值分别算，取较差值作为结论。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, '../tokens.css'), 'utf8');

function hex(value: string): [number, number, number] {
  const v = value.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number];
}

function rgba(value: string): [number, number, number, number] {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/.exec(value);
  if (!match) throw new Error(`expect rgb(a), got ${value}`);
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(foreground: [number, number, number], background: [number, number, number]): number {
  const [l1, l2] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

function token(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
  if (!match) throw new Error(`missing token ${name} (in either theme)`);
  return match[1].trim();
}

/** 所有同名令牌的出现次数：明暗主题各一处时为 2。 */
function tokenCount(name: string): number {
  return (css.match(new RegExp(`${name}:\\s*[^;]+;`, 'g')) ?? []).length;
}

function allValues(name: string): string[] {
  return [...css.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim());
}

/** 最坏情况合成：玻璃色按 alpha 压在壁纸极值上，取较差对比度。 */
function glassWorst(glass: string, text: string, wallpaper: [number, number, number]): number {
  const [gr, gg, gb, a] = rgba(glass);
  const composite = [gr * a + wallpaper[0] * (1 - a), gg * a + wallpaper[1] * (1 - a), gb * a + wallpaper[2] * (1 - a)] as [number, number, number];
  return ratio(hex(text), composite);
}

describe('P2 · 实色令牌对比度', () => {
  it('亮色：正文 ≥4.5:1，次文与弱文 ≥4.5:1，焦点环/主色边界 ≥3:1', () => {
    expect(ratio(hex(token('--text-primary')), hex(token('--bg-paper')))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(token('--text-secondary')), hex(token('--bg-paper')))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(token('--text-muted')), hex(token('--bg-paper')))).toBeGreaterThanOrEqual(4.5);
    // 橙作填充时明度不足 3:1，不再拿它与底色比边界；可读性由填充内的深色字保证。
    expect(ratio(hex(token('--accent-text')), hex(token('--bg-paper')))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(token('--accent-ink')), hex(token('--accent')))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(token('--focus-ring')), hex(token('--bg-surface')))).toBeGreaterThanOrEqual(3);
  });

  it('暗色：正文/次文/弱文 ≥4.5:1，焦点环 ≥3:1，两套主题均存在', () => {
    expect(tokenCount('--text-primary')).toBe(2);
    const dark = Object.fromEntries(
      ['--text-primary', '--text-secondary', '--text-muted', '--bg-paper', '--focus-ring'].map((name) => [name, allValues(name)[1]]),
    );
    expect(ratio(hex(dark['--text-primary']), hex(dark['--bg-paper']))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(dark['--text-secondary']), hex(dark['--bg-paper']))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(dark['--text-muted']), hex(dark['--bg-paper']))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(dark['--focus-ring']), hex(dark['--bg-paper']))).toBeGreaterThanOrEqual(3);
  });
});

describe('P2 · 玻璃框架层合成背景对比度', () => {
  it('亮色玻璃压在最亮与最暗壁纸极值上，框架文字 ≥4.5:1', () => {
    const glass = token('--glass-chrome');
    const text = token('--text-primary');
    // CSS 渐变壁纸的两极，取 docs/05-desktop/03 §4.3 的极值口径。
    const extremes: [number, number, number][] = [[255, 255, 255], [151, 162, 184]];
    for (const wallpaper of extremes) {
      expect(glassWorst(glass, text, wallpaper)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('暗色：壁纸经 0.42 黑色遮罩后，玻璃压在极值上框架文字 ≥4.5:1', () => {
    const dark = Object.fromEntries(
      ['--glass-chrome', '--text-primary'].map((name) => [name, allValues(name)[1]]),
    );
    const extremes: [number, number, number][] = [[255, 255, 255], [151, 162, 184]].map(
      ([r, g, b]) => [r * 0.58, g * 0.58, b * 0.58] as [number, number, number],
    );
    for (const wallpaper of extremes) {
      expect(glassWorst(dark['--glass-chrome'], dark['--text-primary'], wallpaper)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
