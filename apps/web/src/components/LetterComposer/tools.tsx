/**
 * 工具栏图标与工具注册表。
 *
 * 新增工具 = 往 TOOLS 里加一条 + 在 ToolGlyph 里加一个 case。
 * 组件逻辑（LetterComposer）不需要改。
 */
import type { ToolDefinition, ToolGlyphName } from './types';

/** 统一 18px / 1.8 stroke 的线性图标。 */
export function ToolGlyph({ glyph }: { glyph: ToolGlyphName }) {
  switch (glyph) {
    case 'bold':
      return <strong aria-hidden="true">B</strong>;
    case 'italic':
      return <em aria-hidden="true">I</em>;
    case 'underline':
      return <u aria-hidden="true">U</u>;
    case 'ul':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="5" cy="7" r="1" />
          <circle cx="5" cy="12" r="1" />
          <circle cx="5" cy="17" r="1" />
          <path d="M9 7h11M9 12h11M9 17h11" />
        </svg>
      );
    case 'ol':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 6h1v5M3 17h3l-3 3h3M9 7h11M9 12h11M9 17h11" />
        </svg>
      );
    case 'quote':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M7 7h5v5H7zM13 7h5v5h-5z" />
          <path d="M7 12c0 3 2 5 5 5" />
        </svg>
      );
    case 'undo':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M9 7 4 12l5 5" />
          <path d="M4 12h10a6 6 0 0 1 6 6" />
        </svg>
      );
    case 'redo':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="m15 7 5 5-5 5" />
          <path d="M20 12H10a6 6 0 0 0-6 6" />
        </svg>
      );
    default:
      return null;
  }
}

/**
 * 工具注册表。
 *
 * toggle: true 的工具参与 aria-pressed 同步；
 * isAvailable 用于按插槽启用（图片 / Markdown 未来接入时加在这里）。
 */
export const TOOLS: ToolDefinition[] = [
  { id: 'bold', label: '加粗', glyph: 'bold', toggle: true },
  { id: 'italic', label: '斜体', glyph: 'italic', toggle: true },
  { id: 'underline', label: '下划线', glyph: 'underline', toggle: true },
  { id: 'bulletList', label: '项目符号', glyph: 'ul', toggle: true },
  { id: 'orderedList', label: '编号列表', glyph: 'ol', toggle: true },
  { id: 'blockquote', label: '引用', glyph: 'quote', toggle: true },
  { id: 'undo', label: '撤销', glyph: 'undo' },
  { id: 'redo', label: '重做', glyph: 'redo' },
];
