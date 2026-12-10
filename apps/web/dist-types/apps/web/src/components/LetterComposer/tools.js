import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** 统一 18px / 1.8 stroke 的线性图标。 */
export function ToolGlyph({ glyph }) {
    switch (glyph) {
        case 'bold':
            return _jsx("strong", { "aria-hidden": "true", children: "B" });
        case 'italic':
            return _jsx("em", { "aria-hidden": "true", children: "I" });
        case 'underline':
            return _jsx("u", { "aria-hidden": "true", children: "U" });
        case 'ul':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("circle", { cx: "5", cy: "7", r: "1" }), _jsx("circle", { cx: "5", cy: "12", r: "1" }), _jsx("circle", { cx: "5", cy: "17", r: "1" }), _jsx("path", { d: "M9 7h11M9 12h11M9 17h11" })] }));
        case 'ol':
            return (_jsx("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: _jsx("path", { d: "M4 6h1v5M3 17h3l-3 3h3M9 7h11M9 12h11M9 17h11" }) }));
        case 'quote':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("path", { d: "M7 7h5v5H7zM13 7h5v5h-5z" }), _jsx("path", { d: "M7 12c0 3 2 5 5 5" })] }));
        case 'undo':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("path", { d: "M9 7 4 12l5 5" }), _jsx("path", { d: "M4 12h10a6 6 0 0 1 6 6" })] }));
        case 'redo':
            return (_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", "aria-hidden": "true", children: [_jsx("path", { d: "m15 7 5 5-5 5" }), _jsx("path", { d: "M20 12H10a6 6 0 0 0-6 6" })] }));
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
export const TOOLS = [
    { id: 'bold', label: '加粗', glyph: 'bold', toggle: true },
    { id: 'italic', label: '斜体', glyph: 'italic', toggle: true },
    { id: 'underline', label: '下划线', glyph: 'underline', toggle: true },
    { id: 'bulletList', label: '项目符号', glyph: 'ul', toggle: true },
    { id: 'orderedList', label: '编号列表', glyph: 'ol', toggle: true },
    { id: 'blockquote', label: '引用', glyph: 'quote', toggle: true },
    { id: 'undo', label: '撤销', glyph: 'undo' },
    { id: 'redo', label: '重做', glyph: 'redo' },
];
