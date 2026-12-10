import { jsx as _jsx } from "react/jsx-runtime";
/**
 * 首页：整屏只展示鲲鹏动画。
 *
 * 本轮明确要求：
 * - 去掉现有首页的布局设计，首页完全由动画承担展示；
 * - 标题、按钮、文案先全部删掉，把屏幕完整让给动画，后期再考虑如何加回。
 *
 * 因此这里不传 `overlay`：舞台只渲染 canvas，画面上没有任何 DOM 文本。
 * 后续要加文案时，从 `KunpengScene` 的 `overlay` 属性注入即可，
 * 动画组件本身不需要改。
 */
import { KunpengScene } from '../../components/KunpengScene/KunpengScene';
/** 首页。 */
export function HomePage() {
    return _jsx(KunpengScene, {});
}
