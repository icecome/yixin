/**
 * useCharAdvance：量出「一个汉字沿书写方向的步进」。
 *
 * 横排时这个值恒等于字号（实测三款字体 19px 下每字都是 19.000px）。
 * 竖排时由字体自己的竖排度量决定，**不等于字号，且不同字体差异很大**：
 *   霞鹜文楷屏幕版 17/19/22px → 23/25/29px（约 ×1.32，非恒定比例）
 *   朱雀仿宋       17/19/22px → 17/19/22px（×1.0，竖排与横排同宽）
 * 所以不能用一个比例常数去推，必须按当前字体、当前字号实测。
 *
 * 这正是竖排「每隔两列错位半个字」的根因：
 * 原来用字号当步进算每列字数，算出来的列容量比实际能放的多，
 * 于是每列末尾都会多挤进半个字，累积后与界栏错开。
 *
 * 为什么要测两次：首帧 @font-face 往往还没就绪，探针量到的是回落字体
 * （比例 1.0），字体加载完成后这个值会变。因此除了首测，还要在
 * document.fonts 的 loadingdone 与 html[data-letter-font] 变化后重测。
 */
import { useEffect, useState } from 'react';
/** 探针字符：等宽全角，量 10 个取平均以摊掉亚像素误差。 */
const PROBE_TEXT = '一二三四五六七八九十';
/** 在真实 DOM 里量一次竖排步进（px）。测量失败返回 0。 */
function measureVerticalAdvance(fontSize, fontFamily) {
    if (typeof document === 'undefined')
        return 0;
    const probe = document.createElement('div');
    probe.textContent = PROBE_TEXT;
    probe.style.cssText = [
        'position:absolute',
        'left:-9999px',
        'top:0',
        'visibility:hidden',
        'pointer-events:none',
        'writing-mode:vertical-rl',
        `font-size:${fontSize}px`,
        `font-family:${fontFamily}`,
        'line-height:1',
    ].join(';');
    document.body.appendChild(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    if (!(height > 0))
        return 0;
    const perChar = height / PROBE_TEXT.length;
    // 合理区间：0.5em ~ 3em，超出说明量到了异常值
    if (perChar <= fontSize * 0.5 || perChar >= fontSize * 3)
        return 0;
    return Math.round(perChar);
}
/**
 * 返回一个汉字沿书写方向的步进（px）。
 *
 * 返回值恒为整数（量测结果经 Math.round），作为 fitSheet 的 charAdvance 入参。
 * 内核在 advance 之上叠加按字号算的保底间隙（0.15em，恒为正）得出 charStep 与
 * verticalLetterSpacing，任何字体 ink 都不相接；视图层直接消费
 * `--char-step` 与 `--vertical-letter-spacing` CSS 变量，
 * 不再在 CSS 里用 calc 反推字间距；网格步进与实测字宽均由内核统一下发。
 *
 * @param fontSize 正文字号
 * @param layout 版式；横排直接返回字号
 * @param fontFamily 当前生效的信件字体（CSS font-family 串）
 */
export function useCharAdvance(fontSize, layout, fontFamily) {
    // 初值与字号同帧：首帧就让 charStep 与 verticalLetterSpacing 成对更新，
    // 不再用 1.31em 的猜测值造成字体加载完成后跳变。
    const [advance, setAdvance] = useState(() => Math.max(1, Math.round(fontSize)));
    useEffect(() => {
        if (layout !== 'vertical')
            return;
        if (typeof document === 'undefined')
            return;
        let alive = true;
        const remeasure = () => {
            if (!alive)
                return;
            const measured = measureVerticalAdvance(fontSize, fontFamily);
            if (measured > 0)
                setAdvance(measured);
        };
        remeasure();
        // 字体就绪后重测：首帧量到的可能是回落字体
        const fonts = document.fonts;
        fonts?.addEventListener?.('loadingdone', remeasure);
        void fonts?.ready?.then(remeasure);
        // 字体档位变化后重测：fontFamily 传的是 var()，字符串本身不变，
        // 依赖数组抓不到切换，只能盯 html 属性。
        let observer;
        if (typeof MutationObserver !== 'undefined') {
            observer = new MutationObserver(remeasure);
            observer.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-letter-font'],
            });
        }
        return () => {
            alive = false;
            fonts?.removeEventListener?.('loadingdone', remeasure);
            observer?.disconnect();
        };
    }, [fontSize, layout, fontFamily]);
    return layout === 'vertical' ? advance : fontSize;
}
