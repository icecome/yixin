/**
 * 编辑器适配器契约。
 *
 * 设计目标：内核可替换。当前用自写的网格适配器（隐藏 textarea + 自绘），
 * 未来需要表格 / 协同 / Markdown 时可换 Tiptap 适配器，页面组件无需改动。
 */

/** 命令标识（与工具栏按钮一一对应）。 */
export type EditorCommand =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'bulletList'
  | 'orderedList'
  | 'blockquote'
  | 'undo'
  | 'redo';

/** 工具栏图标名。 */
export type ToolGlyphName =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'ul'
  | 'ol'
  | 'quote'
  | 'undo'
  | 'redo';

/** 单个工具的静态定义。 */
export interface ToolDefinition {
  /** 命令标识 */
  id: EditorCommand;
  /** 无障碍名称与 title */
  label: string;
  /** 图标 */
  glyph: ToolGlyphName;
  /** 是否参与 aria-pressed 状态同步（可切换格式） */
  toggle?: boolean;
  /**
   * 能力探测：返回 false 时该按钮不渲染。
   * 用于「未来接入图片 / Markdown 时按插槽启用」的场景。
   */
  isAvailable?: (capabilities: EditorCapabilities) => boolean;
}

/** 适配器向外部暴露的能力声明（供工具栏按需渲染）。 */
export interface EditorCapabilities {
  /** 是否支持图片插入 */
  image: boolean;
  /** 是否支持 Markdown 导入导出 */
  markdown: boolean;
}

/**
 * 编辑器适配器。
 *
 * 自写内核：mountRef 指向承载输入的隐藏 textarea。
 * 外部内核（如 Tiptap）：mountRef 可为 null，由适配器自行渲染。
 */
export interface EditorAdapter {
  /** 挂载点（自写内核使用） */
  getMountNode(): HTMLElement | null;
  /** 当前 HTML */
  getHTML(): string;
  /** 当前纯文本 */
  getText(): string;
  /** 设置内容（回信预填、草稿恢复） */
  setHTML(html: string): void;
  /** 执行命令 */
  run(command: EditorCommand): void;
  /** 查询命令激活态 */
  isActive(command: EditorCommand): boolean;
  /** 聚焦编辑器 */
  focus(): void;
  /** 能力声明 */
  capabilities: EditorCapabilities;
}

/** 编辑器内容变化回调载荷。 */
export interface EditorChangePayload {
  html: string;
  text: string;
}

/** LetterComposer 对外暴露的受控接口。 */
export interface LetterComposerProps {
  /** 内容变化 */
  onChange: (payload: EditorChangePayload) => void;
  /** 初始 HTML（回信预填 / 草稿恢复） */
  initialHtml?: string;
  /** 正文为空时的错误提示 */
  bodyError?: string;
  /** 是否禁用（提交中） */
  disabled?: boolean;
  /** 图片插入插槽（未传则不渲染图片按钮） */
  onImageInsert?: () => void;
  /** Markdown 导入插槽（未传则不渲染导入按钮） */
  onMarkdownImport?: () => void;
  /** 正文字号：决定行数与每行字数（见 computeGrid） */
  letterSize?: import('../../features/letter-font/use-letter-size').LetterSize;
  /** 版式：横排 / 竖排 */
  letterLayout?: import('../../features/letter-font/use-letter-layout').LetterLayout;
  /** 竖排列数：8 列疏朗 / 10 列细密；横排忽略 */
  columnCount?: import('../../lib/paper-preset').ColumnCount;
  /** 字距（相对字号的比例）：字间空隙 / 字号，默认取防重叠下界 */
  letterGap?: number;
  /** 纸张颜色预设 id；不传用默认（朱砂笺） */
  paperId?: string;
  /**
   * 是否使用「自由稿格」模式（窗口化写作视图）。
   *
   * true 时不再有纸张：几何改由 {@link freeSpan} 与 {@link fitFreeSheet}
   * 按可用跨度反推每行字数，行数不限，滚动交给 {@link scrollContainer}。
   * 纸张的一切（框线、纸色、分页、落款）都不参与 —— 它们属于预览。
   * 默认 false，保持纸张模式，既有调用方与测试零改动。
   */
  freeform?: boolean;
  /**
   * 稿格模式的可用跨度（px）：横排 = 可用宽度，竖排 = 可用高度。
   *
   * 只用于推导每行字数；排版完成后与 CSS 的实际宽度无关（不读 clientWidth）。
   * 父级在窗口尺寸变化时重新传入即可，几何随之重算。
   */
  freeSpan?: number;
  /**
   * 稿格模式的滚动容器（必须已经在 DOM 上）。
   *
   * 光标带入视口需要它：`.grid` 在容器里有内边距偏移，
   * 不能像纸张模式那样直接按行号 × pitch 写 scrollTop。
   */
  scrollContainer?: import('react').RefObject<HTMLElement | null>;
  /**
   * 稿格模式：把实际生效的格距与字格步进报给父级（px）。
   *
   * 为什么需要回调：格纹是父级容器上的 CSS 背景，而真实步进由本组件
   * 用「实测字宽 advance」算出来（浏览器字体度量为准，父级算不出）。
   * 两边各算一遍必然漂移：实测父级按 1.35em 估算 26px，真实步进 25.83px，
   * 竖线每格偏 0.17px、几十格后肉眼可见。因此改为单向回传真值。
   */
  onGridChange?: (grid: { pitch: number; charStep: number; cellLead: number }) => void;
  /**
   * 紧凑模式（窗口化稿格）：撤掉纸左侧的纵向工具栏与它预留的 50px，
   * 并把光标方框收紧。工具栏改由页面编辑栏承载。
   *
   * 为什么要显式开关而不是靠 freeform 推导：纸张模式也可能想收窄，
   * 两个维度（有没有纸 / 是否紧凑）在窗口化方案里是独立的。
   */
  compact?: boolean;
  /**
   * 隐藏内置工具条：由页面标题栏的工具条接管（写作态不保留任何页内按钮）。
   * 只有通过 {@link onAdapterReady} 拿到适配器后才有意义。
   */
  hideStrip?: boolean;
  /**
   * 编辑器适配器就绪回调（卸载时回调 null）。
   * 页面级工具条用同一份适配器执行 TOOLS 命令，激活态由页面同源读取。
   */
  onAdapterReady?: (adapter: EditorAdapter | null) => void;
  /**
   * 强调色走页面主题（--notes-accent）：紧凑稿格下光标使用备忘录橙黄。
   * 默认 false 保持旧行为；纸张模式不受影响。
   */
  accent?: boolean;
  /** 当前字数变化回调（标题卡/状态条展示）。 */
  onCharCount?: (count: number) => void;
  /** 撤销 / 重做栈深度变化回调：页面标题栏据此禁用不可用的撤销 / 重做按钮。 */
  onHistoryChange?: (depth: { undo: number; redo: number }) => void;
  /**
   * 纸面尺寸（可选）。
   *
   * 不传时组件自己量槽位高度推导；传了则以传入值为准。
   * 写信页不传它，改用 {@link onSizeChange} 接收量测结果，
   * 再把同一个对象交给预览视图——两边永远是同一张纸。
   */
  size?: import('../../lib/paper-preset').PaperSize;
  /**
   * 量出纸面尺寸后回调。
   *
   * 写作视图的槽位高度就是一页纸的高度；把结果交给父级，
   * 预览视图复用同一尺寸，切换视图时纸张不会突然变大。
   */
  onSizeChange?: (size: import('../../lib/paper-preset').PaperSize) => void;
}
