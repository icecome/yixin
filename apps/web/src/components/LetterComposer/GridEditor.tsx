/**
 * 自绘网格渲染层。
 *
 * 输入由隐藏 textarea 承接，这里只负责把 {@link Doc} 画成纸张上的等宽格子：
 * 每个字占一个固定尺寸的格子，行高 / 列宽由纸张网格给出，因此
 * 「第 N 行第 M 字」的屏幕位置是可精确计算的——光标、选区高亮、
 * 点击命中全部走同一套坐标，不依赖浏览器换行。
 */
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';

import type { BlockType, Doc, InlineSegment, MarkType } from './doc';
import { inlineSegments, splitVisualRows, visualRows } from './doc';
import styles from './GridEditor.module.css';

/** 一个格子的定位结果。 */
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
  /** 单字步进（横排的字宽 / 竖排的字高） */
  cell: number;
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
  /** 滚动容器（供分页测量） */
  scrollRef: MutableRefObject<HTMLDivElement | null>;
  onScroll: () => void;
  /** 把光标落到某个绝对偏移并聚焦输入框 */
  onCaret: (pos: number) => void;
  /** 拖选：把选区设成 [anchor, head] */
  onRange: (anchor: number, head: number) => void;
}

/** 把绝对偏移换算成「视觉行 + 行内列」。 */
function locate(rows: { start: number; end: number }[], pos: number): CellPoint {
  if (rows.length === 0) return { row: 0, column: 0 };
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (pos <= row.end) {
      return { row: index, column: Math.max(0, Math.min(pos - row.start, row.end - row.start)) };
    }
  }
  const lastIndex = rows.length - 1;
  return { row: lastIndex, column: rows[lastIndex].end - rows[lastIndex].start };
}

/** 单行渲染。格式相同的连续字共用一层包装，不逐字套标签。 */
const GridRow = memo(function GridRow(props: {
  text: string;
  segments: InlineSegment[];
  type: BlockType;
  vertical: boolean;
  pitch: number;
  cell: number;
  inkWidth: number;
  inkHeight: number;
  showMarker: boolean;
  marker: string;
}) {
  const { text, segments, type, vertical, pitch, cell, inkWidth, inkHeight, showMarker, marker } = props;

  const body =
    segments.length === 0 ? (
      <span className={styles.cell} style={cellStyle(vertical, pitch, cell)}>
        {'\u200b'}
      </span>
    ) : (
      segments.map((segment, segmentIndex) => {
        const cells: React.ReactNode[] = [];
        for (let index = 0; index < segment.text.length; index += 1) {
          cells.push(
            <span key={index} className={styles.cell} style={cellStyle(vertical, pitch, cell)}>
              {segment.text[index]}
            </span>,
          );
        }
        return (
          <span key={segmentIndex} className={markClass(segment.marks, segment.href !== undefined)}>
            {cells}
          </span>
        );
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

/** 格子样式。 */
function cellStyle(vertical: boolean, pitch: number, cell: number): React.CSSProperties {
  return vertical
    ? { width: `${pitch}px`, height: `${cell}px`, lineHeight: `${cell}px` }
    : { width: `${cell}px`, height: `${pitch}px`, lineHeight: `${pitch}px` };
}

/** 行内格式的 class 组合。 */
function markClass(marks: MarkType[], linked: boolean): string {
  const parts = [styles.segment];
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
    onScroll,
    onCaret,
    onRange,
  } = props;
  const { pitch, cell, inkWidth, inkHeight } = geometry;

  const rows = useMemo(() => visualRows(doc, perLine), [doc, perLine]);

  /** 每行的内联片段（按视觉行切，保证与格子一致）。 */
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

  const caret = useMemo(() => locate(rows, selection.start), [rows, selection.start]);
  const anchor = useMemo(() => locate(rows, selection.end), [rows, selection.end]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  /** 拖选起点；松开指针后清空，避免悬停时继续改选区 */
  const anchorRef = useRef<number | null>(null);

  /** 命中测试：屏幕坐标换算成文本偏移。 */
  const posFromPoint = useCallback(
    (clientX: number, clientY: number): number => {
      const node = scrollRef.current;
      if (node === null || rows.length === 0) return doc.text.length;
      const rect = node.getBoundingClientRect();
      let rowIndex: number;
      let column: number;
      if (vertical) {
        // 竖排容器是 rtl：scrollLeft 为负，从右边界起算
        const fromRight = rect.right - clientX - node.scrollLeft;
        rowIndex = Math.floor(fromRight / pitch);
        const fromTop = clientY - rect.top;
        column = Math.round(fromTop / cell);
      } else {
        const fromTop = clientY - rect.top + node.scrollTop;
        rowIndex = Math.floor(fromTop / pitch);
        column = Math.round((clientX - rect.left + node.scrollLeft) / cell);
      }
      const clampedRow = Math.max(0, Math.min(rowIndex, rows.length - 1));
      const row = rows[clampedRow];
      const maxColumn = row.end - row.start;
      const safeColumn = Math.max(0, Math.min(column, maxColumn));
      return row.start + safeColumn;
    },
    [cell, doc.text.length, pitch, rows, scrollRef, vertical],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      // 拦住浏览器的原生文本选区：可见层是自绘的，原生高亮会与之重叠
      event.preventDefault();
      const pos = posFromPoint(event.clientX, event.clientY);
      anchorRef.current = pos;
      onCaret(pos);
    },
    [disabled, onCaret, posFromPoint],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || event.buttons !== 1) return;
      const anchor = anchorRef.current;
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
    anchorRef.current = null;
  }, []);

  // 选区或文档变化后把滚动位置带到光标处，避免打完字光标跑到视口外
  useEffect(() => {
    const node = scrollRef.current;
    if (node === null) return;
    if (vertical) {
      const left = -caret.row * pitch;
      const right = left - pitch;
      if (left > node.scrollLeft + 1 || right < node.scrollLeft - node.clientWidth) {
        node.scrollLeft = left;
      }
      return;
    }
    const top = caret.row * pitch;
    const bottom = top + pitch;
    if (top < node.scrollTop || bottom > node.scrollTop + node.clientHeight) {
      node.scrollTop = top;
    }
  }, [caret.row, pitch, scrollRef, vertical]);

  /** 选区高亮矩形。 */
  const highlights = useMemo(() => {
    const from = Math.min(caret.row, anchor.row);
    const to = Math.max(caret.row, anchor.row);
    if (selection.end === selection.start) return [];
    const blocks: { key: string; style: React.CSSProperties }[] = [];
    for (let index = from; index <= to; index += 1) {
      const row = rows[index];
      if (row === undefined) continue;
      const startColumn = index === caret.row ? caret.column : 0;
      const endColumn = index === anchor.row ? anchor.column : row.end - row.start;
      const low = Math.min(startColumn, endColumn);
      const high = Math.max(startColumn, endColumn);
      if (high <= low) continue;
      const style: React.CSSProperties = vertical
        ? {
            right: `${index * pitch}px`,
            top: `${low * cell}px`,
            width: `${Math.max(2, pitch * 0.72)}px`,
            height: `${(high - low) * cell}px`,
          }
        : {
            left: `${low * cell}px`,
            top: `${index * pitch}px`,
            width: `${(high - low) * cell}px`,
            height: `${pitch}px`,
          };
      blocks.push({ key: `${index}-${low}-${high}`, style });
    }
    return blocks;
  }, [anchor.column, anchor.row, caret.column, caret.row, cell, pitch, rows, selection.end, selection.start, vertical]);

  /** 光标矩形。 */
  const caretStyle = useMemo<React.CSSProperties>(() => {
    if (vertical) {
      return {
        right: `${caret.row * pitch + (pitch - Math.max(2, pitch * 0.12)) / 2}px`,
        top: `${caret.column * cell}px`,
        width: `${Math.max(2, pitch * 0.12)}px`,
        height: `${cell}px`,
      };
    }
    return {
      left: `${caret.column * cell}px`,
      top: `${caret.row * pitch}px`,
      width: '1.5px',
      height: `${pitch}px`,
    };
  }, [caret.column, caret.row, cell, pitch, vertical]);

  const showPlaceholder = doc.text.length === 0;

  return (
    <div className={styles.frame}>
      <div
        ref={scrollRef}
        className={styles.scroller}
        data-layout={vertical ? 'vertical' : 'horizontal'}
        onScroll={onScroll}
      >
      <div
        ref={rootRef}
        className={styles.grid}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        data-empty={showPlaceholder ? 'true' : undefined}
      >
        {rows.map((row, index) => {
          const text = row.text;
          const segments = rowSegments[index];
          const relative = segments.map((segment) => ({
            ...segment,
            start: segment.start - row.start,
          }));
          const showMarker = row.indexInLine === 0 && (row.type === 'ul' || row.type === 'ol');
          return (
            <GridRow
              key={`${row.line}-${row.indexInLine}`}
              text={text}
              segments={relative}
              type={row.type}
              vertical={vertical}
              pitch={pitch}
              cell={cell}
              inkWidth={inkWidth}
              inkHeight={inkHeight}
              showMarker={showMarker}
              marker={markerOf(row.type, orders[index] ?? 1)}
            />
          );
        })}
        {highlights.map((block) => (
          <span key={block.key} className={styles.selection} style={block.style} aria-hidden="true" />
        ))}
        {selection.end === selection.start ? (
          <span className={styles.caret} style={caretStyle} data-disabled={disabled ? 'true' : undefined} aria-hidden="true" />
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
