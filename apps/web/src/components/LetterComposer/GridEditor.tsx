/**
 * 自绘网格渲染层（连续文本流版）。
 *
 * 竖排不再逐字拆 span：每个视觉行是一列，列内交给浏览器原生
 * writing-mode:vertical-rl 连续排版——标点旋转、括号包裹、避头尾全部由浏览器
 * 处理。逐字 span 会打断连续文本流，是竖排标点错位的根因，已废弃。
 * 横排同理，按视觉行渲染直接文本节点，格式（粗/斜/下划线/链接）落在 run 级。
 *
 * 每列字数仍由视觉行切分 + letter-spacing 补偿保证；界栏由视图层画成背景，
 * 只作视觉参考。光标 / 选区 / 点击命中改用 DOM Range + data-abs-start 映射，
 * 不再依赖「行号 × 格宽」算术。
 *
 * 输入仍由隐藏 textarea 承接，这里只负责把 {@link Doc} 画到纸面上。
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';

import type { BlockType, Doc, InlineSegment, MarkType } from './doc';
import { inlineSegments, splitVisualRows, visualRows } from './doc';
import { caretSideOf, inkCenterOf, verticalInkCenterOf } from '../../features/letter-font/ink-metrics';
import styles from './GridEditor.module.css';

/** 一个格子的定位结果（仅用于滚动跟随与兜底命中）。 */
interface CellPoint {
  /** 视觉行序号 */
  row: number;
  /** 该行内的第几个字 */
  column: number;
}

/** 渲染所需的几何参数。 */
interface GridGeometry {
  /** 行距（横排的行高 / 竖排的列宽） */
  pitch: number;
  /** 单字步进 = 正方形字格边长（横排字宽 / 竖排字高） */
  cell: number;
  /**
   * 一个字形的实测步进（不含字距补偿）。
   *
   * 必须与 cell 分开：`Range` 取单个字符的矩形时，Chrome 会把**尾随的
   * letter-spacing 一并算进宽度**，于是 rect.width = cell 而不是字形墨迹宽。
   * 用 rect 中心当墨迹中心就会偏 (cell − advance)/2，表现为「字贴在光标
   * 方框的左上角、方框整体往右下溢出」——正是用户反馈的错位。
   * 正确做法：墨迹中心 = rect 起点 + advance/2。
   */
  advance: number;
  /** 首字偏移（半个字距），等于 .row 的 padding，供兜底几何使用 */
  lead: number;
  /** 内容区宽（横排）或高（竖排） */
  inkWidth: number;
  inkHeight: number;
  /** 是否竖排 */
  vertical: boolean;
}

/** 组件参数。 */
export interface GridEditorProps {
  doc: Doc;
  selection: { start: number; end: number };
  /** 每行字数 */
  perLine: number;
  geometry: GridGeometry;
  vertical: boolean;
  disabled: boolean;
  placeholder: string;
  describedBy?: string;
  textareaRef: MutableRefObject<HTMLTextAreaElement | null>;
  /**
   * 滚动容器引用。
   *
   * ═══ 两种模式（窗口化写作视图引入）═══
   * 1) 纸张模式（默认）：`scrollRef` 由本组件内部创建并挂到 `.scroller` 上，
   *    滚动发生在纸面内部，翻页器按行距整数倍控制 scrollTop。
   * 2) 稿格模式（`ownScroll=false`）：调用方传入一个**已经在 DOM 上的**滚动
   *    容器（写作窗口的 `.canvas`），`.scroller` 只作为布局盒、不再滚动。
   *
   * 为什么必须允许外部容器：窗口化后写作视图是一条不限长的连续文流，
   * 滚动应由窗口内容区承担（它同时要撑出滚动条、接纳格纹背景）。
   * 若仍锚在 `.scroller` 上，就会出现「外层滚一次、内层再滚一次」的双层滚动，
   * 而光标代入视口的计算也只认内层 —— 打字时光标会滚出可见区。
   */
  scrollRef: MutableRefObject<HTMLElement | null>;
  /**
   * 是否由本组件自行承担滚动（纸张模式）。
   *
   * false 时 `.scroller` 改为 `overflow: visible`、不再挂 `ref`，
   * 由调用方的容器滚动；`onScroll` 也改由调用方在外层监听。
   */
  ownScroll?: boolean;
  /** 滚动容器（供分页测量） */
  onScroll: () => void;
  /** 把光标落到某个绝对偏移并聚焦输入框 */
  onCaret: (pos: number) => void;
  /** 拖选：把选区设成 [anchor, head] */
  onRange: (anchor: number, head: number) => void;
}

/**
 * 把绝对偏移换算成「视觉行 + 行内列」。
 *
 * 归属规则用半开区间 [start, end)：偏移等于某行末尾时属于**下一行行首**，
 * 而不是本行末尾。旧实现用 `pos <= row.end` 先命中本行，于是「刚好填满一行」
 * 时列号等于该行字数、光标被推到框线外——用户反馈的「行末光标显示不全」
 * 就是这条。最后一行之后没有行可归属时，才退回末行末尾。
 */
function locate(rows: readonly { start: number; end: number }[], pos: number): CellPoint {
  if (rows.length === 0) return { row: 0, column: 0 };
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (pos >= row.start && pos < row.end) {
      return { row: index, column: pos - row.start };
    }
  }
  // 没有行把 pos 包在内部（落在末行末尾 / 文档末尾）：归到起点在 pos 之前的最后一行
  let best = 0;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index].start <= pos) best = index;
  }
  const row = rows[best];
  return { row: best, column: Math.min(Math.max(0, pos - row.start), row.end - row.start) };
}

/**
 * 光标归属的格位：把「刚好填满一行」的偏移推到下一行行首。
 *
 * ═══ 为什么不能直接用 locate ═══
 * 文本恰好填满一行时（如每行 8 字、正好输入 8 字），偏移等于该行末尾，
 * 但此时 `visualRows` 只切出这一行——下一行还不存在。光标若留在本行末尾，
 * 方框右半截会压到框线外，正是用户截图里的「行末光标显示不全」。
 * 逻辑上「下一个字」必然落在下一行第一格，所以这里显式把它挪过去：
 *   - 该行已满（字数 = perLine）→ 下一行 column 0（可能是尚不存在的虚拟行）
 *   - 该行未满（文档末尾的短行）→ 留在本行末尾之后，不额外前移
 */
function caretPointOf(
  rows: readonly { start: number; end: number }[],
  pos: number,
  perLine: number,
): CellPoint {
  const point = locate(rows, pos);
  const row = rows[point.row];
  if (row === undefined) return point;
  const rowLength = row.end - row.start;
  const full = rowLength >= Math.max(1, perLine);
  if (point.column >= rowLength && full) {
    return { row: point.row + 1, column: 0 };
  }
  return point;
}

/** 光标 / 选区在 .grid 内的绝对定位矩形（px）。 */
interface OverlayBox {
  key?: string;
  left?: number;
  right?: number;
  top: number;
  width: number;
  height: number;
}

function boxStyle(box: OverlayBox): React.CSSProperties {
  return {
    ...(box.left !== undefined ? { left: `${box.left}px` } : {}),
    ...(box.right !== undefined ? { right: `${box.right}px` } : {}),
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  };
}

/** 一个 run 内按「拉丁/数字成词」再分出的文本片段。 */
interface TextRun {
  key: string;
  text: string;
  /** 该文本节点在 Doc 中的绝对起始偏移 */
  absStart: number;
  latin: boolean;
}

/**
 * 把一个格式片段按连续拉丁/数字切成子片段。
 *
 * 目的：CJK 用 letter-spacing 补偿对齐网格；英文/数字保持 mixed 侧转成词，
 * 补偿清零（否则单词内部会被塞进多余的列间距）。每个子片段都带绝对偏移，
 * 命中时 absStart + offset 即为 Doc 偏移，映射不丢失。
 */
function textRunsOf(segment: InlineSegment): TextRun[] {
  const { text, start } = segment;
  const runs: TextRun[] = [];
  const latin = /[A-Za-z0-9]+/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = latin.exec(text)) !== null) {
    if (match.index > last) {
      runs.push({
        key: `${start}:${last}`,
        text: text.slice(last, match.index),
        absStart: start + last,
        latin: false,
      });
    }
    runs.push({
      key: `${start}:${match.index}`,
      text: match[0],
      absStart: start + match.index,
      latin: true,
    });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    runs.push({ key: `${start}:${last}`, text: text.slice(last), absStart: start + last, latin: false });
  }
  if (runs.length === 0) {
    // 兜底：非空片段理应产生至少一个 run
    runs.push({ key: `${start}:empty`, text: '\u200b', absStart: start, latin: false });
  }
  return runs;
}

/** 行内格式的 class 组合（挪到 run 级，不再逐字套）。 */
function markClass(marks: MarkType[], linked: boolean): string {
  const parts = [styles.run];
  if (marks.includes('bold')) parts.push(styles.bold);
  if (marks.includes('italic')) parts.push(styles.italic);
  if (marks.includes('underline')) parts.push(styles.underline);
  if (linked) parts.push(styles.link);
  return parts.join(' ');
}

/** 列表行首标记。 */
function markerOf(type: BlockType, order: number): string {
  if (type === 'ul') return '\u00b7';
  if (type === 'ol') return `${order}.`;
  return '';
}

/** 一个视觉行（竖排即一列）：内部是连续文本，不再逐字 span。 */
const GridRow = memo(function GridRow(props: {
  rowStart: number;
  text: string;
  segments: InlineSegment[];
  type: BlockType;
  vertical: boolean;
  pitch: number;
  inkWidth: number;
  inkHeight: number;
  showMarker: boolean;
  marker: string;
}) {
  const { rowStart, text, segments, type, vertical, pitch, inkWidth, inkHeight, showMarker, marker } = props;

  const body =
    segments.length === 0 ? (
      // 空文档 / 空行：零宽空格保住行盒，竖排时列盒仍然存在
      <span key="zero" className={styles.run} data-abs-start={rowStart}>
        {'\u200b'}
      </span>
    ) : (
      segments.map((segment) => {
        const base = markClass(segment.marks, segment.href !== undefined);
        return textRunsOf(segment).map((run) => (
          <span
            key={run.key}
            className={run.latin ? `${base} ${styles.latin}` : base}
            data-abs-start={run.absStart}
          >
            {run.text}
          </span>
        ));
      })
    );

  return (
    <div
      className={styles.row}
      data-type={type}
      data-empty={text.length === 0 ? 'true' : undefined}
      style={
        vertical
          ? { width: `${pitch}px`, height: `${inkHeight}px` }
          : { height: `${pitch}px`, width: `${inkWidth}px` }
      }
    >
      {showMarker ? <span className={styles.marker}>{marker}</span> : null}
      {body}
    </div>
  );
});

/** DOM 偏移：某个 Doc 绝对偏移落在哪个文本节点、节点内偏移是多少。 */
function domPositionOf(root: HTMLElement, pos: number): { node: Text; offset: number } | null {
  const spans = Array.from(root.querySelectorAll<HTMLElement>('[data-abs-start]'));
  let best: { node: Text; offset: number; end: number } | null = null;
  for (const span of spans) {
    const absStart = Number(span.getAttribute('data-abs-start'));
    if (!Number.isFinite(absStart)) continue;
    const first = span.firstChild;
    if (first === null || first.nodeType !== 3) continue;
    const node = first as Text;
    const length = node.data.length;
    if (pos >= absStart && pos <= absStart + length) {
      // 正好落在某个 run 的起点：优先取它（光标在首字之前）
      if (pos === absStart) return { node, offset: 0 };
      best = { node, offset: pos - absStart, end: absStart + length };
      if (pos < absStart + length) break;
      // 落在 run 末端：继续找下一个从 pos 开始的 run
    }
  }
  if (best !== null) return { node: best.node, offset: best.offset };
  if (spans.length > 0) {
    const target = pos <= 0 ? spans[0] : spans[spans.length - 1];
    const first = target.firstChild;
    if (first !== null && first.nodeType === 3) {
      const node = first as Text;
      return { node, offset: pos <= 0 ? 0 : node.data.length };
    }
  }
  return null;
}

/** jsdom / 老浏览器未实现 Range 的矩形 API 时安全降级为空。 */
function rangeRects(range: Range): DOMRect[] {
  if (typeof range.getClientRects !== 'function') return [];
  try {
    return Array.from(range.getClientRects());
  } catch {
    return [];
  }
}

function rangeBox(range: Range): DOMRect | null {
  const rects = rangeRects(range);
  if (rects.length > 0) return rects[0];
  if (typeof range.getBoundingClientRect === 'function') {
    try {
      return range.getBoundingClientRect();
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 光标方框（几何兜底）：不依赖 DOM Range 的近似定位。
 *
 * 书写轴中心 = 笔位原点 + 半个前进宽；交叉轴 = 行盒内墨迹中心（横排）
 * 或列正中（竖排），与主路径 {@link caretBoxFromDom} 同源，两条路径在
 * 任何环境下给出一致的位置。
 *
 * ═══ 行末光标要落到下一行首字 ═══
 * 每行刚好填满时，偏移等于本行末尾，而下一行还不存在（文本还没到那儿）。
 * 此时按 {@link caretPointOf} 归到下一行 column 0，方框就不会压到框线外。
 */
function caretBoxOf(
  pos: number,
  vertical: boolean,
  pitch: number,
  cell: number,
  advance: number,
  lead: number,
  rows: readonly { start: number; end: number }[],
  side: number,
  perLine: number,
  fontSize: number,
): OverlayBox | null {
  if (rows.length === 0) return null;
  const point = caretPointOf(rows, pos, perLine);
  const step = Math.max(1, cell);
  const box = Math.max(4, Math.min(side, step));
  const half = box / 2;
  const axis = lead + point.column * step + advance / 2;
  const cross = point.row * pitch + (vertical ? pitch / 2 : inkCenterOf(fontSize, pitch));
  if (vertical) {
    return {
      right: point.row * pitch + pitch / 2 - half,
      top: axis - half,
      width: box,
      height: box,
    };
  }
  return {
    left: axis - half,
    top: cross - half,
    width: box,
    height: box,
  };
}

/**
 * 基于 DOM 实测字形位置定位光标（真实浏览器主路径）。
 *
 * 为什么不用 column×charStep 的纯几何：
 *   - 它与浏览器真实排版会分叉：字体实际 advance、标点避头尾、英文侧转
 *     都会让字形偏离理想网格，换字号 / 字体尤其明显。
 * 为什么不能直接用 Range 矩形的中心：
 *   - `Range` 取单字矩形时，Chrome 把**尾随的 letter-spacing 也算进宽度**，
 *     于是 rect.width = charStep 而不是字形墨迹宽；矩形中心与墨迹中心
 *     相差 (charStep − advance)/2，方框就整体偏出。
 * 正确做法（方框贴墨迹，而不是贴字格）：
 *   - 书写轴（横排 x / 竖排 y）：墨迹中心 = 笔位原点 + 该字实测墨迹中心。
 *     横排用 (right − left)/2；竖排用 fontAscent + (descent − ascent)/2。
 *   - 交叉轴：字形在行 / 列内居中，用 row×pitch + pitch/2，与界栏同源，
 *     不依赖 Range 的行盒高度（它受 line-height 影响）。
 *   - 方框边长 side = 参考墨迹 + 2×CARET_PAD，比字只大一点。
 * 光标落在文档末尾时取前一个字，沿书写轴顺延一格。
 */
function caretBoxFromDom(
  root: HTMLElement,
  pos: number,
  vertical: boolean,
  cell: number,
  advance: number,
  pitch: number,
  rows: readonly { start: number; end: number }[],
  docLength: number,
  side: number,
  font: string,
  fontSize: number,
  perLine: number,
  lead: number,
): OverlayBox | null {
  if (typeof document === 'undefined' || typeof document.createRange !== 'function') return null;
  if (rows.length === 0) return null;
  const step = Math.max(1, cell);
  const point = caretPointOf(rows, Math.min(pos, docLength), perLine);
  /*
   * 光标落在「尚未存在的下一行」（每行刚好填满）时没有 DOM 矩形可测，
   * 直接按几何推算，和兜底路径同源。
   */
  if (point.row >= rows.length) {
    return caretBoxOf(pos, vertical, pitch, cell, advance, lead, rows, side, perLine, fontSize);
  }
  const rectOf = (at: { node: Text; offset: number } | null): DOMRect | null => {
    if (at === null || at.offset >= at.node.data.length) return null;
    try {
      const range = document.createRange();
      range.setStart(at.node, at.offset);
      range.setEnd(at.node, at.offset + 1);
      return rangeBox(range);
    } catch {
      return null;
    }
  };
  let rect = pos < docLength ? rectOf(domPositionOf(root, pos)) : null;
  let at = pos < docLength ? domPositionOf(root, pos) : null;
  // 末尾 / run 边界：退一格取前一个字形，再把方框沿书写轴顺延一格
  let shift = 0;
  if (rect === null && pos > 0) {
    at = domPositionOf(root, pos - 1);
    rect = rectOf(at);
    shift = step;
  }
  if (rect === null) return null;

  const base = root.getBoundingClientRect();
  const box = Math.max(4, Math.min(side, step));
  const half = box / 2;
  /*
   * 交叉轴中心。
   *
   * 横排：字形墨迹在行盒里并不居中——字体盒上下不对称，墨迹重心偏上，
   *   于是墨迹中心落在行盒中心下方约 0.09em。旧实现用 pitch/2，像素实测
   *   （32px「田」）方框比墨迹中心高 3px，正是「光标位置偏、要往下挪」。
   *   这里按字号加固定下沉量，同一字体字号下是常量，光标不会逐字跳动。
   * 竖排：交叉轴是水平方向，实测墨迹在列内左右居中（32px：左 5.75 / 右 5.81），
   *   直接用 pitch/2，不加下沉量。
   */
  const cross = vertical ? pitch / 2 : inkCenterOf(fontSize, pitch);

  /*
   * 书写轴中心 = 笔位原点 + 半个前进宽。
   *
   * 横排：笔位原点 = rect.left。矩形宽度含尾随 letter-spacing，所以不能用
   *       矩形中心，否则整体右偏 (charStep − advance)/2；用 advance/2 与
   *       实测墨迹中心差 0.5px 内，且不依赖 canvas 度量（canvas 对带
   *       unicode-range 的 webfont 会回落默认字体，量出的值不可用）。
   * 竖排：笔位原点 = rect.top。矩形高度是 charStep，比字形大一圈，
   *       墨迹中心比矩形中心高 1.2~2.5px（实测），直接用矩形中心会让
   *       方框偏低——用 verticalInkCenterOf 按字体盒反推。
   * 落在文档末尾、取前一个字时，沿书写轴顺延一格。
   */
  const axisCenter = vertical
    ? rect.top - base.top + verticalInkCenterOf(font, fontSize, rect.height) + shift
    : rect.left - base.left + advance / 2 + shift;
  if (vertical) {
    return {
      right: point.row * pitch + cross - half,
      top: axisCenter - half,
      width: box,
      height: box,
    };
  }
  return {
    left: axisCenter - half,
    top: point.row * pitch + cross - half,
    width: box,
    height: box,
  };
}

/** 选区矩形：Range 覆盖 [start,end)，getClientRects 每个视觉行一块。 */
function highlightBoxesOf(
  root: HTMLElement,
  start: number,
  end: number,
  vertical: boolean,
  pitch: number,
): OverlayBox[] {
  if (end <= start || typeof document === 'undefined' || typeof document.createRange !== 'function') {
    return [];
  }
  const from = domPositionOf(root, start);
  const to = domPositionOf(root, end);
  if (from === null || to === null) return [];
  let range: Range;
  try {
    range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
  } catch {
    return [];
  }
  const base = root.getBoundingClientRect();
  return rangeRects(range).map((rect, index) =>
    vertical
      ? {
          key: String(index),
          right: base.right - rect.right,
          top: rect.top - base.top,
          width: rect.width || pitch,
          height: rect.height || pitch,
        }
      : {
          key: String(index),
          left: rect.left - base.left,
          top: rect.top - base.top,
          width: rect.width,
          height: rect.height || pitch,
        },
  );
}

/** 带原生命中 API 的 Document（TS lib 未收录 caretRangeFromPoint）。 */
type CaretDocument = Document & {
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
};

/** 网格编辑器。 */
export function GridEditor(props: GridEditorProps) {
  const {
    doc,
    selection,
    perLine,
    geometry,
    vertical,
    disabled,
    placeholder,
    describedBy,
    textareaRef,
    scrollRef,
    ownScroll = true,
    onScroll,
    onCaret,
    onRange,
  } = props;
  const { pitch, cell, advance, lead, inkWidth, inkHeight } = geometry;

  const rows = useMemo(() => visualRows(doc, perLine), [doc, perLine]);

  /** 每行的内联片段（绝对偏移，供 data-abs-start 与 Range 命中共用）。 */
  const rowSegments = useMemo(
    () => rows.map((row) => inlineSegments(doc, row.start, row.end)),
    [doc, rows],
  );

  /** 列表序号：连续同类列表块内递增。 */
  const orders = useMemo(() => {
    const counters = new Map<number, number>();
    const result: number[] = [];
    let run = 0;
    let current: BlockType | null = null;
    for (const row of rows) {
      if (row.type !== 'ol') {
        if (row.indexInLine === 0) current = null;
        result.push(0);
        continue;
      }
      if (row.indexInLine === 0 || current !== 'ol') {
        run = 0;
        current = 'ol';
      }
      if (row.indexInLine === 0) run += 1;
      counters.set(row.line, run);
      result.push(counters.get(row.line) ?? 1);
    }
    return result;
  }, [rows]);

  /** 仅用于滚动跟随：折叠光标落在第几列/行。 */
  const caret = useMemo(
    () => caretPointOf(rows, selection.start, perLine),
    [rows, selection.start, perLine],
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  /** 拖选起点；松开指针后清空，避免悬停时继续改选区 */
  const dragAnchorRef = useRef<number | null>(null);

  const [caretBox, setCaretBox] = useState<OverlayBox | null>(null);
  const [highlightBoxes, setHighlightBoxes] = useState<OverlayBox[]>([]);

  // DOM 更新后、绘制前用 Range 重新定位光标与选区（无闪烁）。
  // 依赖里不含两个 state，setState 触发的重渲染不会再跑本 effect。
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    /*
     * 字体与字号直接读计算样式：它们是 CSS 变量下发的，TS 侧不知道实际值，
     * 而光标方框尺寸要按「当前字体在该字号下的墨迹」算，必须取渲染后的真值。
     */
    const computed = window.getComputedStyle(root);
    const font = computed.fontFamily;
    const fontSize = Number.parseFloat(computed.fontSize) || cell;
    const side = caretSideOf(fontSize, cell);
    // 真实浏览器用 Range 实测字形盒定位，任意字体 / 字号都覆盖完整字符；
    // jsdom 等无法测量时回退到几何近似。
    setCaretBox(
      caretBoxFromDom(
        root,
        selection.start,
        vertical,
        cell,
        advance,
        pitch,
        rows,
        doc.text.length,
        side,
        font,
        fontSize,
        perLine,
        lead,
      ) ?? caretBoxOf(selection.start, vertical, pitch, cell, advance, lead, rows, side, perLine, fontSize),
    );
    setHighlightBoxes(
      highlightBoxesOf(
        root,
        Math.min(selection.start, selection.end),
        Math.max(selection.start, selection.end),
        vertical,
        pitch,
      ),
    );
  }, [doc, selection.start, selection.end, vertical, pitch, cell, advance, lead, rows]);

  /** 命中测试：屏幕坐标换算成文本偏移。 */
  const posFromPoint = useCallback(
    (clientX: number, clientY: number): number => {
      // 首选浏览器原生命中：视口坐标已含滚动，无需手动修正。
      // 文本被切成多个 run 节点，命中后靠 data-abs-start 映射回 Doc 偏移。
      if (typeof document !== 'undefined') {
        const d = document as CaretDocument;
        let hitNode: Node | null = null;
        let hitOffset = 0;
        if (typeof d.caretRangeFromPoint === 'function') {
          const range = d.caretRangeFromPoint(clientX, clientY);
          if (range !== null) {
            hitNode = range.startContainer;
            hitOffset = range.startOffset;
          }
        } else if (typeof d.caretPositionFromPoint === 'function') {
          const point = d.caretPositionFromPoint(clientX, clientY);
          if (point !== null) {
            hitNode = point.offsetNode;
            hitOffset = point.offset;
          }
        }
        if (hitNode !== null) {
          const element =
            hitNode.nodeType === 3 ? (hitNode as Text).parentElement : (hitNode as Element);
          const span = element?.closest?.('[data-abs-start]') as HTMLElement | null;
          if (span !== null) {
            const absStart = Number(span.getAttribute('data-abs-start'));
            if (Number.isFinite(absStart)) {
              return Math.max(0, Math.min(absStart + hitOffset, doc.text.length));
            }
          }
        }
      }

      // 兜底：jsdom / 不支持原生命中时退回格子算术（竖排 rtl 负 scrollLeft）
      const node = scrollRef.current;
      if (node === null || rows.length === 0) return doc.text.length;
      const rect = node.getBoundingClientRect();
      let rowIndex: number;
      let column: number;
      if (vertical) {
        const fromRight = rect.right - clientX - node.scrollLeft;
        rowIndex = Math.floor(fromRight / pitch);
        column = Math.round((clientY - rect.top) / cell);
      } else {
        rowIndex = Math.floor((clientY - rect.top + node.scrollTop) / pitch);
        column = Math.round((clientX - rect.left + node.scrollLeft) / cell);
      }
      const clampedRow = Math.max(0, Math.min(rowIndex, rows.length - 1));
      const row = rows[clampedRow];
      const safeColumn = Math.max(0, Math.min(column, row.end - row.start));
      return row.start + safeColumn;
    },
    [cell, doc.text.length, pitch, rows, scrollRef, vertical],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      // 拦住浏览器原生文本选区：可见层用 Range 自绘高亮，原生高亮会与之重叠
      event.preventDefault();
      const pos = posFromPoint(event.clientX, event.clientY);
      dragAnchorRef.current = pos;
      onCaret(pos);
    },
    [disabled, onCaret, posFromPoint],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || event.buttons !== 1) return;
      const anchor = dragAnchorRef.current;
      if (anchor === null) return;
      event.preventDefault();
      const pos = posFromPoint(event.clientX, event.clientY);
      if (pos === anchor) {
        onCaret(anchor);
        return;
      }
      onRange(Math.min(anchor, pos), Math.max(anchor, pos));
    },
    [disabled, onCaret, onRange, posFromPoint],
  );

  const handlePointerUp = useCallback(() => {
    dragAnchorRef.current = null;
  }, []);

  // 选区或文档变化后把滚动位置带到光标处，避免打完字光标跑到视口外。
  //
  // 两种坐标系必须分开算：
  //   纸张模式：.scroller 与 .grid 原点重合，行号 × pitch 就是 scrollTop；
  //   稿格模式：外部容器 .canvas 有内边距（整页留白），.grid 在容器里偏移
  //             了 pad-top / pad-left，必须扣掉这段偏移，否则每次都会把
  //             光标顶到「第 1 行 + 内边距」之上，表现为不停往上跳。
  // 同时用容器自身的 getBoundingClientRect 与 .grid 的实测位置换算，
  // 不依赖任何写死的 padding 值（窗口化后内边距会随断点变化）。
  useEffect(() => {
    const node = scrollRef.current;
    if (node === null) return;

    /*
     * 书写轴方向上的「行号 × pitch」换算到容器坐标：
     * 横排用 vertical 轴（top）与 scrollTop，竖排用水平轴与 scrollLeft。
     */
    const verticalAxis = vertical;
    const pitchAt = pitch > 0 ? pitch : 1;

    if (!ownScroll) {
      const grid = rootRef.current;
      if (grid === null) return;
      const containerRect = node.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      if (verticalAxis) {
        // 竖排：书写轴自上而下，列自右向左；用 grid 的顶部对齐容器顶部
        const topInView = gridRect.top - containerRect.top;
        const top = topInView + caret.row * pitchAt;
        const bottom = top + pitchAt;
        if (top < 0 || bottom > node.clientHeight) {
          node.scrollTop += top - Math.max(0, (node.clientHeight - pitchAt) / 2);
        }
        return;
      }
      const topInView = gridRect.top - containerRect.top;
      const top = topInView + caret.row * pitchAt;
      const bottom = top + pitchAt;
      if (top < 0 || bottom > node.clientHeight) {
        node.scrollTop += top - Math.max(0, (node.clientHeight - pitchAt) / 2);
      }
      return;
    }

    if (verticalAxis) {
      const left = -caret.row * pitchAt;
      const right = left - pitchAt;
      if (left > node.scrollLeft + 1 || right < node.scrollLeft - node.clientWidth) {
        node.scrollLeft = left;
      }
      return;
    }
    const top = caret.row * pitchAt;
    const bottom = top + pitchAt;
    if (top < node.scrollTop || bottom > node.scrollTop + node.clientHeight) {
      node.scrollTop = top;
    }
  }, [caret.row, pitch, scrollRef, vertical, ownScroll]);

  const showPlaceholder = doc.text.length === 0;

  return (
    <div className={styles.frame}>
      <div
        // 稿格模式不挂 ref、不接管滚动：滚动权在调用方的 .canvas 上。
        // 挂上去会让「光标带入视口」读写内层这个永不滚动的盒子，滚不动。
        ref={
          ownScroll
            ? // 内层 .scroller 就是 div，与外部容器（HTMLElement）共用这条 ref；
              // 只为满足 React 的 Ref<HTMLDivElement> 泛型做一次显式窄化。
              (scrollRef as MutableRefObject<HTMLDivElement | null>)
            : undefined
        }
        className={styles.scroller}
        data-layout={vertical ? 'vertical' : 'horizontal'}
        data-own-scroll={ownScroll ? 'true' : 'false'}
        onScroll={ownScroll ? onScroll : undefined}
      >
        <div
          ref={rootRef}
          className={styles.grid}
          data-empty={showPlaceholder ? 'true' : undefined}
          style={
            vertical
              ? { width: `${rows.length * pitch}px`, height: `${inkHeight}px` }
              : { width: `${inkWidth}px`, height: `${rows.length * pitch}px` }
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {rows.map((row, index) => (
            <GridRow
              key={`${row.line}-${row.indexInLine}`}
              rowStart={row.start}
              text={row.text}
              segments={rowSegments[index]}
              type={row.type}
              vertical={vertical}
              pitch={pitch}
              inkWidth={inkWidth}
              inkHeight={inkHeight}
              showMarker={row.indexInLine === 0 && (row.type === 'ul' || row.type === 'ol')}
              marker={markerOf(row.type, orders[index] ?? 1)}
            />
          ))}
          {highlightBoxes.map((box) => (
            <span key={box.key} className={styles.selection} style={boxStyle(box)} aria-hidden="true" />
          ))}
          {selection.end === selection.start ? (
            <span
              className={styles.caret}
              style={
                boxStyle(
                  caretBox ??
                    (vertical
                      ? { right: (pitch - cell) / 2, top: lead, width: cell, height: cell }
                      : { left: lead, top: (pitch - cell) / 2, width: cell, height: cell }),
                )
              }
              data-disabled={disabled ? 'true' : undefined}
              aria-hidden="true"
            />
          ) : null}
          {showPlaceholder ? <span className={styles.placeholder}>{placeholder}</span> : null}
        </div>
      </div>
      <textarea
        ref={textareaRef}
        className={styles.input}
        role="textbox"
        aria-multiline="true"
        aria-label="信件正文"
        aria-describedby={describedBy}
        readOnly={disabled}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        tabIndex={disabled ? -1 : 0}
      />
    </div>
  );
}

/** 供外部复用的行切分。 */
export { splitVisualRows };
