import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Skeleton：加载骨架（列表 / 详情两种形态）。
 *
 * 语义：容器 aria-busy，内含 sr-only 的 role="status" 文案，
 * 视觉骨架对读屏不可见（aria-hidden）。
 *
 * 动效：shimmer 在 prefers-reduced-motion 下由 global.css 全局降级为静态。
 */
import styles from './Skeleton.module.css';
/** 列表骨架：卡片形状占位。 */
export function SkeletonList({ count = 3 }) {
    return (_jsxs("div", { className: styles.list, "aria-busy": "true", children: [_jsx("span", { className: "visually-hidden", role: "status", children: "\u6B63\u5728\u52A0\u8F7D\u4FE1\u4EF6" }), Array.from({ length: count }, (_, index) => (_jsxs("div", { className: styles.card, "aria-hidden": "true", children: [_jsx("div", { className: `${styles.bar} ${styles.barMeta}` }), _jsx("div", { className: `${styles.bar} ${styles.barTitle}` }), _jsx("div", { className: `${styles.bar} ${styles.barBody}` }), _jsx("div", { className: `${styles.bar} ${styles.barTail}` })] }, index)))] }));
}
/** 详情骨架：标题 + 正文行。 */
export function SkeletonDetail() {
    return (_jsxs("div", { className: styles.detail, "aria-busy": "true", children: [_jsx("span", { className: "visually-hidden", role: "status", children: "\u6B63\u5728\u52A0\u8F7D\u4FE1\u4EF6" }), _jsx("div", { className: `${styles.bar} ${styles.barTitle}`, "aria-hidden": "true" }), [100, 82, 100, 82, 100, 60].map((width, index) => (_jsx("div", { className: `${styles.bar} ${styles.barLine}`, style: { width: `${width}%` }, "aria-hidden": "true" }, index)))] }));
}
