/**
 * GridEditor 渲染层测试。
 *
 * jsdom 没有真实排版：Range.getClientRects / caretRangeFromPoint 需 mock。
 * 因此这里验证「渲染结构 + 绝对偏移映射 + 命中回调 + CSS 策略」，
 * 不硬依赖像素位置。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { addMark, createDoc } from '../doc';
import { GridEditor } from '../GridEditor';
import type { GridEditorProps } from '../GridEditor';

function makeProps(overrides: Partial<GridEditorProps> = {}): GridEditorProps {
  return {
    doc: createDoc(''),
    selection: { start: 0, end: 0 },
    perLine: 13,
    geometry: { pitch: 40, cell: 25, advance: 19, lead: 3, inkWidth: 520, inkHeight: 325, vertical: false },
    vertical: false,
    disabled: false,
    placeholder: '写下您想说的话…',
    textareaRef: { current: null },
    scrollRef: { current: null },
    onScroll: vi.fn(),
    onCaret: vi.fn(),
    onRange: vi.fn(),
    ...overrides,
  };
}

/** jsdom 无 PointerEvent：用 MouseEvent 发 pointerdown/move 才有 clientX/clientY/buttons。 */
function pointer(type: 'pointerdown' | 'pointermove', x: number, y: number): MouseEvent {
  return new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: 1 });
}

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function fakeRange(node: Node, offset: number, rects: DOMRect[] = []): Range {
  return {
    startContainer: node,
    startOffset: offset,
    endContainer: node,
    endOffset: offset,
    setStart: vi.fn(),
    setEnd: vi.fn(),
    collapse: vi.fn(),
    getClientRects: () => rects,
    getBoundingClientRect: () => rects[0] ?? rect(0, 0, 0, 0),
  } as unknown as Range;
}

function withCaretRangeFromPoint<T>(fn: ReturnType<typeof vi.fn>, body: () => T): T {
  Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: fn });
  try {
    return body();
  } finally {
    Reflect.deleteProperty(document, 'caretRangeFromPoint');
  }
}

describe('GridEditor 连续文本流渲染', () => {
  it('按 run 渲染直接文本节点，不逐字拆 span', () => {
    const { container } = render(<GridEditor {...makeProps({ doc: createDoc('见字如面') })} />);
    const runs = Array.from(container.querySelectorAll('[data-abs-start]'));
    expect(runs.length).toBe(1);
    expect(runs[0].textContent).toBe('见字如面');
    expect(runs[0].getAttribute('data-abs-start')).toBe('0');
  });

  it('格式片段各自成 run，data-abs-start 为 Doc 绝对偏移', () => {
    const doc = addMark(createDoc('甲乙丙丁'), 1, 3, 'bold');
    const { container } = render(<GridEditor {...makeProps({ doc })} />);
    const runs = Array.from(container.querySelectorAll('[data-abs-start]'));
    expect(runs.map((run) => run.getAttribute('data-abs-start'))).toEqual(['0', '1', '3']);
    expect(runs.map((run) => run.textContent)).toEqual(['甲', '乙丙', '丁']);
  });

  it('连续英文/数字单独成 run，不与 CJK 一起加列补偿', () => {
    const { container } = render(<GridEditor {...makeProps({ doc: createDoc('见ABC面') })} />);
    const runs = Array.from(container.querySelectorAll('[data-abs-start]'));
    expect(runs.map((run) => run.textContent)).toEqual(['见', 'ABC', '面']);
    expect(runs.map((run) => run.getAttribute('data-abs-start'))).toEqual(['0', '1', '4']);
  });

  it('空文档用零宽空格保住行盒，并保留 placeholder', () => {
    const { container } = render(<GridEditor {...makeProps()} />);
    const run = container.querySelector('[data-abs-start]');
    expect(run?.textContent).toBe('\u200b');
    expect(run?.getAttribute('data-abs-start')).toBe('0');
    expect(screen.getByText('写下您想说的话…')).toBeDefined();
  });

  it('竖排标记 data-layout，grid 尺寸按视觉行数 × pitch', () => {
    const doc = createDoc('甲乙丙丁戊');
    const geometry = { pitch: 40, cell: 25, advance: 19, lead: 3, inkWidth: 320, inkHeight: 325, vertical: true };
    const { container } = render(
      <GridEditor {...makeProps({ doc, vertical: true, geometry })} />,
    );
    const scroller = container.querySelector('[data-layout]') as HTMLElement;
    expect(scroller.getAttribute('data-layout')).toBe('vertical');
    const grid = scroller.firstElementChild as HTMLElement;
    expect(grid.style.width).toBe('40px');
    expect(grid.style.height).toBe('325px');
  });

  it('不再渲染自绘方块光标，由 textarea 原生光标接管（横排）', () => {
    const { container } = render(<GridEditor {...makeProps({ doc: createDoc('甲乙') })} />);
    expect(container.querySelector('[class*="caret"]')).toBeNull();
    const input = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(input).not.toBeNull();
  });

  it('不再渲染自绘方块光标（竖排）', () => {
    const { container } = render(
      <GridEditor {...makeProps({ doc: createDoc('甲乙'), vertical: true })} />,
    );
    expect(container.querySelector('[class*="caret"]')).toBeNull();
  });

  it('折叠光标停在行末时也不渲染方块光标', () => {
    const { container } = render(
      <GridEditor
        {...makeProps({ doc: createDoc('甲乙丙丁'), perLine: 4, selection: { start: 4, end: 4 } })}
      />,
    );
    expect(container.querySelector('[class*="caret"]')).toBeNull();
  });

  it('CSS 不再含方块光标与闪烁动画，原生光标用 --rule-color 可见', () => {
    const path = resolve(process.cwd(), 'src/components/LetterComposer/GridEditor.module.css');
    const css = readFileSync(path, 'utf8');
    expect(css).not.toContain('caret-blink');
    expect(css).not.toContain('.caret');
    expect(css).toContain('caret-color: var(--rule-color)');
    expect(css).not.toContain('caret-color: transparent');
  });

  it('单击命中：caretRangeFromPoint 命中 run 文本节点后映射回绝对偏移', () => {
    const onCaret = vi.fn();
    const { container } = render(
      <GridEditor {...makeProps({ doc: createDoc('甲乙丙丁'), onCaret })} />,
    );
    const grid = container.querySelector('[data-abs-start]')?.parentElement as HTMLElement;
    const text = grid.querySelector('[data-abs-start]')?.firstChild as Text;
    const hit = vi.fn().mockReturnValue(fakeRange(text, 2, [rect(10, 10, 25, 40)]));
    withCaretRangeFromPoint(hit, () => {
      fireEvent(grid, pointer('pointerdown', 20, 30));
    });
    expect(hit).toHaveBeenCalledWith(20, 30);
    expect(onCaret).toHaveBeenCalledWith(2);
  });

  it('拖选：pointermove 把锚点与命中点按大小排序后回调', () => {
    const onCaret = vi.fn();
    const onRange = vi.fn();
    const { container } = render(
      <GridEditor {...makeProps({ doc: createDoc('甲乙丙丁'), onCaret, onRange })} />,
    );
    const grid = container.querySelector('[data-abs-start]')?.parentElement as HTMLElement;
    const text = grid.querySelector('[data-abs-start]')?.firstChild as Text;
    const hit = vi
      .fn()
      .mockReturnValueOnce(fakeRange(text, 3))
      .mockReturnValueOnce(fakeRange(text, 1));
    withCaretRangeFromPoint(hit, () => {
      fireEvent(grid, pointer('pointerdown', 10, 10));
      fireEvent(grid, pointer('pointermove', 30, 10));
    });
    expect(onCaret).toHaveBeenCalledWith(3);
    expect(onRange).toHaveBeenCalledWith(1, 3);
  });

  it('CSS 用原生竖排与字距补偿，且已删除 vert hack 与逐字定宽', () => {
    const path = resolve(process.cwd(), 'src/components/LetterComposer/GridEditor.module.css');
    const css = readFileSync(path, 'utf8');
    expect(css).toContain('writing-mode: vertical-rl');
    expect(css).toContain('text-orientation: mixed');
    expect(css).toContain('letter-spacing: var(--letter-spacing, 0)');
    expect(css).toContain('padding-left: var(--cell-lead, 0)');
    expect(css).toContain('padding-top: var(--cell-lead, 0)');
    expect(css).not.toContain("'vert'");
    expect(css).not.toContain('line-height: `${cell}px`');
  });
});
