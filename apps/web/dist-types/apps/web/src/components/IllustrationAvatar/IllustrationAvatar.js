import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * IllustrationAvatar：预设插画头像渲染器（F-02）。
 *
 * 为什么用 SVG 而非图片：F-02 明确「插画头像」且负向清单排除「照片头像」，
 * 用代码绘制的几何插画可以从类型层面保证「只有预设、无上传」。
 */
import { AVATAR_PRESETS } from '@chisu/shared-types';
function presetOf(avatarKey) {
    return AVATAR_PRESETS.find((item) => item.key === avatarKey) ?? AVATAR_PRESETS[0];
}
/**
 * 渲染一枚插画头像。
 * @param props 见 {@link IllustrationAvatarProps}。
 */
export function IllustrationAvatar({ avatarKey, size = 56, label }) {
    const preset = presetOf(avatarKey);
    const common = { fill: 'none', stroke: preset.accent, strokeWidth: 1.6, strokeLinecap: 'round' };
    return (_jsxs("svg", { width: size, height: size, viewBox: "0 0 64 64", role: "img", "aria-label": label ?? `插画头像：${preset.label}`, "data-avatar": preset.key, style: { display: 'block', borderRadius: '50%' }, children: [_jsx("circle", { cx: "32", cy: "32", r: "31", fill: preset.tint, stroke: preset.accent, strokeWidth: "1" }), preset.key === 'fern' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M32 48V22" }), _jsx("path", { d: "M32 26c-6 0-10-3-11-8 6-1 10 2 11 8Z" }), _jsx("path", { d: "M32 34c-6 0-10-3-11-8 6-1 10 2 11 8Z" }), _jsx("path", { d: "M32 26c6 0 10-3 11-8-6-1-10 2-11 8Z" }), _jsx("path", { d: "M32 34c6 0 10-3 11-8-6-1-10 2-11 8Z" })] })) : null, preset.key === 'lantern' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M32 16v4" }), _jsx("rect", { x: "22", y: "20", width: "20", height: "24", rx: "4" }), _jsx("path", { d: "M26 20v24M38 20v24" }), _jsx("path", { d: "M32 44v4" })] })) : null, preset.key === 'whale' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M14 34c6-8 16-11 24-8 4 1.5 7 4 9 7-2 4-6 7-11 8-9 2-17-1-22-7Z" }), _jsx("path", { d: "M47 33c3-3 5-2 5 1s-2 4-5 2" }), _jsx("circle", { cx: "24", cy: "32", r: "1.4", fill: preset.accent, stroke: "none" })] })) : null, preset.key === 'owl' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M20 26c0-6 5-10 12-10s12 4 12 10v10c0 6-5 10-12 10s-12-4-12-10V26Z" }), _jsx("circle", { cx: "26", cy: "30", r: "3" }), _jsx("circle", { cx: "38", cy: "30", r: "3" }), _jsx("path", { d: "M32 34l-3 4h6l-3-4Z", fill: preset.accent, stroke: "none" })] })) : null, preset.key === 'fox' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M18 24l6-6 8 6 8-6 6 6-4 16c-2 5-6 8-10 8s-8-3-10-8l-4-16Z" }), _jsx("circle", { cx: "27", cy: "32", r: "1.5", fill: preset.accent, stroke: "none" }), _jsx("circle", { cx: "37", cy: "32", r: "1.5", fill: preset.accent, stroke: "none" })] })) : null, preset.key === 'moon' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M38 18a16 16 0 1 0 8 26 14 14 0 0 1-8-26Z" }), _jsx("circle", { cx: "22", cy: "22", r: "1.2", fill: preset.accent, stroke: "none" })] })) : null, preset.key === 'crane' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M22 44c0-10 6-18 14-20l6-6-2 8c6 3 8 8 6 12-2 5-9 8-16 8h-8Z" }), _jsx("circle", { cx: "40", cy: "22", r: "1.4", fill: preset.accent, stroke: "none" })] })) : null, preset.key === 'letter' ? (_jsxs("g", { ...common, children: [_jsx("rect", { x: "18", y: "22", width: "28", height: "20", rx: "2" }), _jsx("path", { d: "M18 24l14 10 14-10" })] })) : null, preset.key === 'kite' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M32 14l12 12-12 16-12-16 12-12Z" }), _jsx("path", { d: "M32 42c2 4-2 6-4 8" })] })) : null, preset.key === 'stone' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M20 38c0-8 5-14 12-14s12 6 12 14c0 5-5 8-12 8s-12-3-12-8Z" }), _jsx("path", { d: "M26 32c2 2 4 3 6 3" })] })) : null, preset.key === 'pine' ? (_jsx("g", { ...common, children: _jsx("path", { d: "M32 16l8 12h-5l7 11h-6l6 9H22l6-9h-6l7-11h-5l8-12Z" }) })) : null, preset.key === 'ink' ? (_jsxs("g", { ...common, children: [_jsx("path", { d: "M32 16c6 8 10 13 10 19a10 10 0 1 1-20 0c0-6 4-11 10-19Z" }), _jsx("path", { d: "M28 38c1 3 3 4 6 4" })] })) : null] }));
}
