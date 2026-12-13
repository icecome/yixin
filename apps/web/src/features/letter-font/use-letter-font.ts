/**
 * 信件正文字体切换。
 *
 * 三个选项：楷体（霞鹜文楷屏幕阅读版）、仿宋（朱雀仿宋）、系统默认。
 * 写入 `html[data-letter-font]`，由 tokens.css 的覆盖块切换到对应 CSS 变量，
 * 再经 `--font-letter` 传导到信件正文、信纸预览与详情页正文。
 *
 * 与主题（data-theme）同一模式：属性驱动 + localStorage 持久化 + 首帧前写入防闪烁。
 */
import { useCallback, useEffect, useState } from 'react';

/**
 * 可选字体标识。
 *
 * 'system' 回落到 --font-sans；其余各自对应 tokens.css 里的一条
 * html[data-letter-font=...] 覆盖块。
 *
 * 五款都是可商用字体（全部 SIL OFL 1.1）：
 *   霞鹜文楷      印刷体，屏幕阅读优化
 *   朱雀仿宋      印刷体，仿宋
 *   马善政毛笔    毛笔体，楷书偏行，笔锋清晰
 *   站酷快乐体    手写体，圆润活泼，字形清晰
 *   站酷小薇      手写体，清秀工整，接近手写笔记
 */
export type LetterFont = 'kai' | 'fangsong' | 'mashan' | 'kuaile' | 'xiaowei' | 'system';

const STORAGE_KEY = 'yixin-letter-font';

/** 字体选项元数据：界面展示与字体族名一致，避免用户对不上。 */
export const LETTER_FONT_OPTIONS: ReadonlyArray<{
  value: LetterFont;
  label: string;
  /** 分组：下拉菜单里按此顺序排列 */
  group: '印刷体' | '手写体' | '系统';
  /** 预览样张用的字体族（直接写死，不依赖当前生效值） */
  sampleFamily: string;
}> = [
  { value: 'kai', label: '霞鹜文楷', group: '印刷体', sampleFamily: "'LXGW WenKai Screen', system-ui, sans-serif" },
  { value: 'fangsong', label: '朱雀仿宋', group: '印刷体', sampleFamily: "'Zhuque Fangsong', system-ui, sans-serif" },
  { value: 'mashan', label: '马善政毛笔', group: '手写体', sampleFamily: "'Ma Shan Zheng', system-ui, sans-serif" },
  { value: 'kuaile', label: '站酷快乐体', group: '手写体', sampleFamily: "'ZCOOL KuaiLe', system-ui, sans-serif" },
  { value: 'xiaowei', label: '站酷小薇', group: '手写体', sampleFamily: "'ZCOOL XiaoWei', system-ui, sans-serif" },
  { value: 'system', label: '系统默认', group: '系统', sampleFamily: 'var(--font-sans)' },
];

function isLetterFont(value: string | null): value is LetterFont {
  return LETTER_FONT_OPTIONS.some((option) => option.value === value);
}

/** 读取已存偏好；无记录或非法值时返回 'kai'。 */
export function readStoredLetterFont(): LetterFont {
  if (typeof window === 'undefined') return 'kai';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isLetterFont(raw) ? raw : 'kai';
  } catch {
    return 'kai';
  }
}

/**
 * 字体 CSS 的懒加载。
 *
 * 两份 @font-face 规则合计约 143 KB（gzip 32 KB），不进主包：
 * 只有用户真正选中某个字体时才注入它的样式表。
 * `@font-face` 本身不下载字形，字形由 unicode-range 在渲染时按需拉取。
 */
const FONT_CSS_LOADERS: Record<Exclude<LetterFont, 'system'>, () => Promise<unknown>> = {
  kai: () => import('lxgw-wenkai-screen-webfont/lxgwwenkaiscreen.css'),
  fangsong: () => import('@free-fonts/zhuque-fangsong/zhuque-fangsong.css'),
  mashan: () => import('@fontsource/ma-shan-zheng/400.css'),
  kuaile: () => import('@fontsource/zcool-kuaile/400.css'),
  xiaowei: () => import('@fontsource/zcool-xiaowei/400.css'),
};

const loadedFonts = new Set<LetterFont>();

/** 加载某个字体的 @font-face；失败时静默降级到系统字体。 */
async function ensureFontCss(font: LetterFont): Promise<void> {
  if (font === 'system') return;
  if (loadedFonts.has(font)) return;
  loadedFonts.add(font);
  try {
    await FONT_CSS_LOADERS[font]();
  } catch {
    // 样式表加载失败：回退链里的系统字体会接管，不阻断写信
    loadedFonts.delete(font);
  }
}

/** 把字体写到 html 属性，并按需加载对应的 @font-face。 */
function applyLetterFont(font: LetterFont): void {
  // 三档都写属性：system 也必须有显式分支，移除属性会回落到楷体默认值
  document.documentElement.setAttribute('data-letter-font', font);
  void ensureFontCss(font);
}

/** 字体切换 hook：返回当前值与 setter。 */
export function useLetterFont(): {
  letterFont: LetterFont;
  setLetterFont: (next: LetterFont) => void;
} {
  const [letterFont, setState] = useState<LetterFont>(() => readStoredLetterFont());

  // 首帧同步：index.html 的内联脚本已处理防闪烁，这里兜底非 SSR 场景
  useEffect(() => {
    applyLetterFont(letterFont);
  }, [letterFont]);

  const setLetterFont = useCallback((next: LetterFont) => {
    setState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 隐私模式下写不了 localStorage：本次会话仍生效，只是不持久
    }
  }, []);

  return { letterFont, setLetterFont };
}
