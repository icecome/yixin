/**
 * 图标方块内的内容渲染。
 *
 * 三条渲染路线，按优先级固定，不允许出现第四条：
 * 1. 内置应用：`svgPath` 非空，画矢量路径，随主题色变化。
 * 2. 书签且有图标：`icon` 非空，贴 `<img>`。
 * 3. 其余：首字母回退块。
 *
 * 加载失败一律降级到第 3 条，并且**不跳布局**：`<img>` 与回退块占用同一个
 * 32×32 盒子，失败时只是内容替换，容器尺寸不变。`width` / `height` 写成
 * 显式属性也是为此 —— 浏览器在图片解码前就按属性预留空间，不会先塌再撑。
 *
 * 失败状态按 `src` 记忆而不是布尔量：同一个组件实例换了一个新图标时，
 * 布尔量会让新图直接不显示。记下「哪个 src 失败过」，换了地址就重新尝试。
 */
import { useState } from 'react';

import styles from './PanelIcon.module.css';

/** 图标在方块内的可视边长（像素），与 PanelIcon.module.css 的 .image 保持一致。 */
const TILE_CONTENT_PX = 32;

export interface PanelIconProps {
  /** 内置应用的 SVG 路径数据（`d` 属性）。有值时优先于 `icon`。 */
  svgPath?: string | null;
  /** 书签图标 URL。null 表示没有图标，走字母回退。 */
  icon: string | null;
  /** 用于字母回退与无障碍名称。 */
  title: string;
}

export function PanelIcon({ svgPath, icon, title }: PanelIconProps) {
  /** 已经加载失败的 src。换成新地址时自动失效，无需手动重置。 */
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (typeof svgPath === 'string' && svgPath.length > 0) {
    return (
      <svg
        className={styles.svg}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d={svgPath} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (icon !== null && icon !== failedSrc) {
    return (
      <img
        className={styles.image}
        src={icon}
        alt=""
        width={TILE_CONTENT_PX}
        height={TILE_CONTENT_PX}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailedSrc(icon)}
      />
    );
  }

  return <span className={styles.fallback}>{title.slice(0, 1)}</span>;
}
