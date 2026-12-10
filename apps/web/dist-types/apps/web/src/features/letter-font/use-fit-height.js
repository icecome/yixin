/**
 * useFitHeight：把元素高度压到「视口内、页脚之上」。
 *
 * 为什么还需要它：AppShell 的 fill 模式已经让 main 吃满剩余高度，
 * 但写信页内部还有页标题、提示条、草稿条，它们的高度随内容变化，
 * 纯 CSS 的 calc() 拼不出精确值。这里实测「元素顶部到页脚」的距离，
 * 作为页面高度，使整页恰好一屏、不出现纵向滚动条。
 *
 * 只更新超过 2px 的变化，避免「设高度 → 触发 ResizeObserver → 再设高度」的循环。
 */
import { useEffect, useState } from 'react';
/** 元素底部与页脚之间保留的间距。 */
const GAP = 12;
/**
 * 计算并跟踪元素可用高度。
 *
 * @param ref 需要限高的元素
 * @param enabled 为 false 时不限高（如移动端改为自然流）
 */
export function useFitHeight(ref, enabled = true) {
    const [height, setHeight] = useState(0);
    useEffect(() => {
        if (!enabled) {
            setHeight(0);
            return;
        }
        const el = ref.current;
        if (el === null)
            return;
        const read = () => {
            const rect = el.getBoundingClientRect();
            const top = rect.top + window.scrollY;
            // 必须用 data-app-footer：信纸内部也有 <footer>（寄往地址），
            // 用 querySelector('footer') 会先命中它，拿到错误高度。
            const footer = document.querySelector('[data-app-footer]');
            const footerHeight = footer === null ? 0 : footer.getBoundingClientRect().height;
            const next = Math.max(280, Math.round(window.innerHeight - top - footerHeight - GAP));
            setHeight((prev) => (Math.abs(prev - next) < 2 ? prev : next));
        };
        read();
        window.addEventListener('resize', read);
        const observer = new ResizeObserver(read);
        observer.observe(document.body);
        return () => {
            window.removeEventListener('resize', read);
            observer.disconnect();
        };
    }, [ref, enabled]);
    return height;
}
