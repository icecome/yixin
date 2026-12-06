/**
 * IllustrationAvatar：预设插画头像渲染器（F-02）。
 *
 * 为什么用 SVG 而非图片：F-02 明确「插画头像」且负向清单排除「照片头像」，
 * 用代码绘制的几何插画可以从类型层面保证「只有预设、无上传」。
 */
import { AVATAR_PRESETS } from '@chisu/shared-types';

export interface IllustrationAvatarProps {
  /** 预设 key（非法值回落到第一个预设）。 */
  avatarKey: string | null;
  /** 直径（px）。 */
  size?: number;
  /** 无障碍标签（缺省用预设名）。 */
  label?: string;
}

function presetOf(avatarKey: string | null) {
  return AVATAR_PRESETS.find((item) => item.key === avatarKey) ?? AVATAR_PRESETS[0];
}

/**
 * 渲染一枚插画头像。
 * @param props 见 {@link IllustrationAvatarProps}。
 */
export function IllustrationAvatar({ avatarKey, size = 56, label }: IllustrationAvatarProps) {
  const preset = presetOf(avatarKey);
  const common = { fill: 'none', stroke: preset.accent, strokeWidth: 1.6, strokeLinecap: 'round' as const };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={label ?? `插画头像：${preset.label}`}
      data-avatar={preset.key}
      style={{ display: 'block', borderRadius: '50%' }}
    >
      <circle cx="32" cy="32" r="31" fill={preset.tint} stroke={preset.accent} strokeWidth="1" />
      {preset.key === 'fern' ? (
        <g {...common}>
          <path d="M32 48V22" />
          <path d="M32 26c-6 0-10-3-11-8 6-1 10 2 11 8Z" />
          <path d="M32 34c-6 0-10-3-11-8 6-1 10 2 11 8Z" />
          <path d="M32 26c6 0 10-3 11-8-6-1-10 2-11 8Z" />
          <path d="M32 34c6 0 10-3 11-8-6-1-10 2-11 8Z" />
        </g>
      ) : null}
      {preset.key === 'lantern' ? (
        <g {...common}>
          <path d="M32 16v4" />
          <rect x="22" y="20" width="20" height="24" rx="4" />
          <path d="M26 20v24M38 20v24" />
          <path d="M32 44v4" />
        </g>
      ) : null}
      {preset.key === 'whale' ? (
        <g {...common}>
          <path d="M14 34c6-8 16-11 24-8 4 1.5 7 4 9 7-2 4-6 7-11 8-9 2-17-1-22-7Z" />
          <path d="M47 33c3-3 5-2 5 1s-2 4-5 2" />
          <circle cx="24" cy="32" r="1.4" fill={preset.accent} stroke="none" />
        </g>
      ) : null}
      {preset.key === 'owl' ? (
        <g {...common}>
          <path d="M20 26c0-6 5-10 12-10s12 4 12 10v10c0 6-5 10-12 10s-12-4-12-10V26Z" />
          <circle cx="26" cy="30" r="3" />
          <circle cx="38" cy="30" r="3" />
          <path d="M32 34l-3 4h6l-3-4Z" fill={preset.accent} stroke="none" />
        </g>
      ) : null}
      {preset.key === 'fox' ? (
        <g {...common}>
          <path d="M18 24l6-6 8 6 8-6 6 6-4 16c-2 5-6 8-10 8s-8-3-10-8l-4-16Z" />
          <circle cx="27" cy="32" r="1.5" fill={preset.accent} stroke="none" />
          <circle cx="37" cy="32" r="1.5" fill={preset.accent} stroke="none" />
        </g>
      ) : null}
      {preset.key === 'moon' ? (
        <g {...common}>
          <path d="M38 18a16 16 0 1 0 8 26 14 14 0 0 1-8-26Z" />
          <circle cx="22" cy="22" r="1.2" fill={preset.accent} stroke="none" />
        </g>
      ) : null}
      {preset.key === 'crane' ? (
        <g {...common}>
          <path d="M22 44c0-10 6-18 14-20l6-6-2 8c6 3 8 8 6 12-2 5-9 8-16 8h-8Z" />
          <circle cx="40" cy="22" r="1.4" fill={preset.accent} stroke="none" />
        </g>
      ) : null}
      {preset.key === 'letter' ? (
        <g {...common}>
          <rect x="18" y="22" width="28" height="20" rx="2" />
          <path d="M18 24l14 10 14-10" />
        </g>
      ) : null}
      {preset.key === 'kite' ? (
        <g {...common}>
          <path d="M32 14l12 12-12 16-12-16 12-12Z" />
          <path d="M32 42c2 4-2 6-4 8" />
        </g>
      ) : null}
      {preset.key === 'stone' ? (
        <g {...common}>
          <path d="M20 38c0-8 5-14 12-14s12 6 12 14c0 5-5 8-12 8s-12-3-12-8Z" />
          <path d="M26 32c2 2 4 3 6 3" />
        </g>
      ) : null}
      {preset.key === 'pine' ? (
        <g {...common}>
          <path d="M32 16l8 12h-5l7 11h-6l6 9H22l6-9h-6l7-11h-5l8-12Z" />
        </g>
      ) : null}
      {preset.key === 'ink' ? (
        <g {...common}>
          <path d="M32 16c6 8 10 13 10 19a10 10 0 1 1-20 0c0-6 4-11 10-19Z" />
          <path d="M28 38c1 3 3 4 6 4" />
        </g>
      ) : null}
    </svg>
  );
}
