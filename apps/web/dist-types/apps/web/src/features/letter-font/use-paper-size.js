/**
 * usePaperSize：按视口尺寸解析纸张规格。
 *
 * 编辑区（LetterComposer）与预览信纸（LetterPaper）必须用同一套尺寸，
 * 否则「写的时候」和「寄出去的样子」会不一致。这里集中监听视口并缓存结果。
 */
import { useEffect, useState } from 'react';
import { PAPER_SIZE, resolvePaperSize, } from '../../lib/paper-preset';
function readViewport() {
    if (typeof window === 'undefined') {
        return { width: 1440, height: 900 };
    }
    return {
        width: window.innerWidth,
        height: window.innerHeight,
    };
}
/** 返回按当前视口计算出的横排 / 竖排纸张尺寸。 */
export function usePaperSize() {
    const [viewport, setViewport] = useState(readViewport);
    useEffect(() => {
        const onResize = () => {
            const next = readViewport();
            setViewport((prev) => prev.width === next.width && prev.height === next.height ? prev : next);
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return resolvePaperSize(viewport.width, viewport.height);
}
/** 未挂载 / SSR 时的静态基准尺寸，供测试与常量比较使用。 */
export const STATIC_PAPER_SIZE = PAPER_SIZE;
