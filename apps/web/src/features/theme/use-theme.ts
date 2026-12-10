/**
 * 主题：明 / 暗双主题，跟随 `html[data-theme]`。
 *
 * 优先级：localStorage > prefers-color-scheme > light。
 * 首屏防闪白由 `index.html` 的内联脚本完成（在 CSS 之前执行），
 * 本模块只负责运行期切换与持久化，避免两处各写一套判定。
 */
import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

/** localStorage 键名（与 index.html 内联脚本保持一致）。 */
export const THEME_STORAGE_KEY = 'yixin-theme';

function readStoredTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'dark' || raw === 'light' ? raw : null;
  } catch {
    return null;
  }
}

function readSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** 解析当前应生效的主题。 */
export function resolveInitialTheme(): ThemeMode {
  return readStoredTheme() ?? readSystemTheme();
}

/** 把主题写到 DOM 与 localStorage。 */
export function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // 隐私模式：仅本次会话生效
  }
}

export interface UseThemeResult {
  theme: ThemeMode;
  /** 切换到另一个主题。 */
  toggle: () => void;
  /** 直接设置主题。 */
  setTheme: (next: ThemeMode) => void;
}

/**
 * 主题 hook：挂载时同步 DOM（内联脚本已设过一次，这里兜底），
 * 卸载时不清理 —— 主题是全局状态，不应该随组件卸载回退。
 */
export function useTheme(): UseThemeResult {
  const [theme, setThemeState] = useState<ThemeMode>(() => resolveInitialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // 跟随系统：仅在用户没有手动选择过主题时生效。
  // 手动切换过一次后，localStorage 有值，这里就不再覆盖用户选择。
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent): void => {
      if (readStoredTheme() !== null) return;
      setThemeState(event.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggle = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, toggle, setTheme };
}
