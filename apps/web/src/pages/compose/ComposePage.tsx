/**
 * 写信页。
 *
 * 两种身份共用同一页面，差异集中在右侧信息栏：
 * - 匿名：可关闭「提供联系邮箱」，关闭后收件人只看到「匿名访客」；
 * - 注册：发件邮箱只读，可选择是否在信中展示邮箱（关闭后展示昵称）。
 *
 * ═══ 写作 / 预览的分工 ═══
 * 写作页只给「落笔时的观感」：纸、行、字。
 * 预览页给完整的成品样式：落款、日期、附件、页码、寄往地址。
 * 两个视图共用同一张 B5 纸（同一个 size 对象），切换时纸张尺寸不变。
 *
 * ═══ 为什么用 hidden 而不是条件渲染 ═══
 * 卸载 LetterComposer 会销毁编辑器内核状态，切回时正文与撤销栈全丢。
 * 所以两个视图都常驻，用 `hidden` 切换；`[hidden]{display:none}` 在 global.css 里
 * 强制生效，否则组件的 display:grid 会盖掉它，导致两个视图同时占位、页面被撑高。
 *
 * ═══ 为什么整页限高 ═══
 * 一屏放得下一整页信纸，页面本身不出现纵向滚动条。高度由 useFitHeight 实测
 * 「页面顶部到页脚之间」的可用空间，再按比例切给纸张与侧栏。
 *
 * 字数不设上限：界面只展示已写字数，超长由后端分段存储。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { AttachmentPicker, type PickedAttachment } from '../../components/AttachmentPicker/AttachmentPicker';
import { LetterComposer } from '../../components/LetterComposer/LetterComposer';
import { MarkdownEditor } from '../../components/LetterComposer/MarkdownEditor';
import type { EditorAdapter, EditorChangePayload, EditorCommand } from '../../components/LetterComposer/types';
import { TOOLS, ToolGlyph } from '../../components/LetterComposer/tools';
import { LetterPaper } from '../../components/LetterPaper/LetterPaper';
import { OverlayScrollbars } from '../../components/OverlayScrollbars/OverlayScrollbars';
import { readErrorMessage } from '../../lib/http';
import { countChars } from '../../lib/format';
import {
  LETTER_FONT_OPTIONS,
  useLetterFont,
  type LetterFont,
} from '../../features/letter-font/use-letter-font';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import {
  COLUMN_COUNT_OPTIONS,
  useColumnCount,
  type ColumnCount,
} from '../../features/letter-font/use-column-count';
import {
  LETTER_LAYOUT_OPTIONS,
  useLetterLayout,
  type LetterLayout,
} from '../../features/letter-font/use-letter-layout';
import {
  DEFAULT_PAPER_FRAME,
  DEFAULT_PAPER_PATTERN,
  DEFAULT_PAPER_TINT,
  fitSheet,
  FRAME_OPTIONS,
  PATTERN_OPTIONS,
  PAPER_TINTS,
  paperKeyOf,
  sizeOf,
  type FrameStyle,
  type PaperPattern,
  type PaperSize,
} from '../../lib/paper-preset';
import {
  LETTER_SIZE_MAX,
  LETTER_SIZE_MIN,
  LETTER_SIZE_STEP,
  useLetterSize,
  type LetterSize,
} from '../../features/letter-font/use-letter-size';
import {
  gapPxOf,
  LETTER_GAP_MAX,
  LETTER_GAP_MIN,
  LETTER_GAP_STEP,
  useLetterGap,
} from '../../features/letter-font/use-letter-gap';
import { useCreatePublicLetter, usePublicLetter } from '../../features/letters/public-api';
import { useCurrentUser, useIsAuthenticated } from '../../features/session/use-session';
import { readDraft, useDraft, useUnloadGuard } from './useDraft';
import {
  notifyWindowActions,
  registerWindowAction,
  useWindowActionHosted,
} from '../../features/desktop/window-actions';
import styles from './ComposePage.module.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 回信引用块的 HTML 模板。 */
function buildQuoteHtml(letterNo: string, excerpt: string): string {
  const safe = excerpt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<blockquote><p>${safe}</p></blockquote><p><br></p>`;
}

/** 写信页自有状态：主题外，三栏布局与浮层开关都是本地 UI 状态。 */

/** 「于」只读日期：空草稿写「今天」已有的日期，草稿恢复后取保存日期。 */
function formatTodayLabel(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 收件人文件夹键：空收件人归「未指定」；比较时大小写与首尾空白归一。 */
const UNASSIGNED_KEY = '';
const NAV_COLLAPSED_KEY = 'chisu.compose.navCollapsed';

interface RecipientFolder {
  key: string;
  label: string;
  count: number;
}

function recipientKeyOf(toEmail: string): string {
  return toEmail.trim().toLowerCase();
}

function readNavCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(NAV_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 左栏文件夹树的数据源：现有草稿存储只有当前槽位的一份草稿（按身份分槽），
 * 不是服务端草稿列表；这里把「当前草稿 + 已落盘的同槽草稿」按 toEmail 归并，
 * 不伪造不存在的信件。当前内存草稿永远显示；同槽落盘草稿保留它自己的收件人卡，
 * 这样「恢复」入口在切换文件夹后仍找得到。
 */
function buildRecipientFolders(
  drafts: Array<{ title: string; toEmail: string; text: string; savedAt: string }>,
): RecipientFolder[] {
  const map = new Map<string, RecipientFolder>();
  for (const item of drafts) {
    const key = recipientKeyOf(item.toEmail);
    const existing = map.get(key);
    if (existing !== undefined) {
      existing.count += 1;
    } else {
      map.set(key, { key, label: key === UNASSIGNED_KEY ? '未指定' : key, count: 1 });
    }
  }
  // 「未指定」放末尾，其余按字母序
  return Array.from(map.values()).sort((a, b) => {
    if (a.key === b.key) return 0;
    if (a.key === UNASSIGNED_KEY) return 1;
    if (b.key === UNASSIGNED_KEY) return -1;
    return a.key.localeCompare(b.key);
  });
}

/** 便签卡时间：优先保存时间的 HH:mm，没有则当前时间；两者都只给到分钟。 */
function formatNoteTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 写信页。
 */
export function ComposePage() {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const replyTo = search.get('replyTo');
  const authenticated = useIsAuthenticated();
  const user = useCurrentUser();
  const createMutation = useCreatePublicLetter();
  const { letterFont, setLetterFont } = useLetterFont();
  const { letterSize, setLetterSize } = useLetterSize();
  const { letterLayout, setLetterLayout } = useLetterLayout();
  const { columnCount, setColumnCount } = useColumnCount();
  const { letterGap, setLetterGap } = useLetterGap();

  const [title, setTitle] = useState('');
  const [toEmail, setToEmail] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [signature, setSignature] = useState('');
  const [provideContactEmail, setProvideContactEmail] = useState(true);
  const [showEmail, setShowEmail] = useState(false);
  const [html, setHtml] = useState('');
  const [text, setText] = useState('');
  const [initialHtml, setInitialHtml] = useState<string | undefined>(undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [replyLoaded, setReplyLoaded] = useState(false);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  // 预览左侧面板折叠：写作态的目录/便签栏始终可见，不折叠
  const [previewSideOpen, setPreviewSideOpen] = useState(true);
  // 窄屏（<820px）下便签列表与正文区二选一显示；桌面三栏并排
  const [mobilePane, setMobilePane] = useState<'list' | 'editor'>('editor');
  // 窄屏判定与 CSS 的 820 断点同步：<820 时侧栏隐藏，标题/保存/恢复改挂便签列表顶部
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 819px)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 819px)');
    const onChange = (): void => setIsNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  // 页面级胶囊工具条持有的编辑器适配器；LetterComposer 通过 onAdapterReady 上报
  const adapterRef = useRef<EditorAdapter | null>(null);
  const [formatState, setFormatState] = useState<Record<string, boolean>>({});
  // 撤销 / 重做栈深度：标题栏工具条据此禁用不可用的按钮
  const [historyDepth, setHistoryDepth] = useState<{ undo: number; redo: number }>({ undo: 0, redo: 0 });
  // 适配器就绪代数：挂载 / 重建后同步一次标题栏，让格式按钮的可用态跟上
  const [adapterReadyEpoch, setAdapterReadyEpoch] = useState(0);
  // 预览翻页交给 LetterPaper 自带的分页器（信纸下方），标题栏不再放翻页器
  // 当前字数：写作态侧栏与列表卡展示；由 LetterComposer 上报，空稿为 0
  const [charCount, setCharCount] = useState(0);
  // 重建编辑器内核的代号：恢复草稿 / 回信预填 / 新建便签改 initialHtml 时递增，
  // 否则 LetterComposer 只在首次挂载消费 initialHtml（seededRef），新内容进不去。
  const [editorEpoch, setEditorEpoch] = useState(0);
  // 左栏收件人文件夹折叠状态：持久化到 localStorage，窄屏仍走 mobilePane
  const [navCollapsed, setNavCollapsed] = useState<boolean>(readNavCollapsed);
  // 自绘滚动条的挂载点：宿主 = 本页根（position: relative，窗口内容区整块），
  // 各滚动区自身是 scrollRef；浮层由 OverlayScrollbars 绘制，贴根节点右缘 3px。
  const pageRef = useRef<HTMLDivElement>(null);
  const navSideRef = useRef<HTMLElement>(null);
  const noteListRef = useRef<HTMLElement>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement>(null);
  const previewSideBodyRef = useRef<HTMLDivElement>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  // 选中的收件人文件夹（键）；默认 = 当前草稿所属收件人，切草稿/改收件人时跟随
  const [selectedRecipient, setSelectedRecipient] = useState<string>(UNASSIGNED_KEY);
  // 写作态草稿列表只认这一份当前草稿，列表卡时间随保存刷新
  const initialDateRef = useRef(formatTodayLabel(new Date()));
  // 便签列表的恢复提示与草稿机制沿用；这一步只拆布局不动数据流
  // 纸张拆成三个正交维度：纸色 / 框型 / 界栏。
  // 旧版是一维预设表，6 色 × 2 框型 = 14 张卡，侧栏因此出现滚动条。
  const [paperTint, setPaperTint] = useState<string>(DEFAULT_PAPER_TINT);
  const [paperFrame, setPaperFrame] = useState<FrameStyle>(DEFAULT_PAPER_FRAME);
  const [paperPattern, setPaperPattern] = useState<PaperPattern>(DEFAULT_PAPER_PATTERN);
  const paperId = paperKeyOf(paperTint, paperFrame, paperPattern);
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  // 侧栏草稿块常驻：有残留时显示恢复入口，没有时只显示保存状态
  const [storedDraftAt, setStoredDraftAt] = useState<string | null>(null);

  // 纸张尺寸：稿格写作视图没有纸，预览自行量测（LetterComposer 在稿格模式
  // 下不再回传 onSizeChange，否则会把稿格跨度当成纸面尺寸）。
  // 这里保留一个确定性基线，仅供侧栏「几行 × 每行几字」估读。
  const paperSize: PaperSize = useMemo(() => sizeOf(fitSheet(620, letterSize)), [letterSize]);

  // 竖排的单字步进不等于字号，必须与写作视图量同一份，否则侧栏行列数与实际纸面不一致
  const charAdvance = useCharAdvance(letterSize, letterLayout, 'var(--font-letter)');

  /** 当前纸面的网格：侧栏展示「几行 × 每行几字」。 */
  const sheetGrid = useMemo(
    () =>
      fitSheet(paperSize.height, letterSize, letterLayout, charAdvance, columnCount, undefined, letterGap),
    [paperSize, letterSize, letterLayout, charAdvance, columnCount, letterGap],
  );
  void sheetGrid;
  void charAdvance;

  // 回信：按编号拉取原信，预填收件人与引用块
  const replyQuery = usePublicLetter(replyTo);

  const fromEmail = authenticated ? user?.email ?? '当前账号邮箱' : '匿名访客';
  const ownerId = authenticated ? user?.id ?? null : null;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(NAV_COLLAPSED_KEY, navCollapsed ? '1' : '0');
    } catch {
      // 隐私模式下 localStorage 不可写：折叠状态退化为会话内
    }
  }, [navCollapsed]);

  // 草稿：进页面先看有没有残留，有则在侧栏给出恢复入口
  useEffect(() => {
    if (replyTo !== null) return; // 回信不复用旧草稿，避免引用块串味
    setStoredDraftAt(readDraft(ownerId)?.savedAt ?? null);
  }, [ownerId, replyTo]);

  const { savedAt } = useDraft({
    ownerId,
    // 有未关闭的残留草稿时暂停自动保存，避免覆盖掉待恢复的内容
    enabled: storedDraftAt === null,
    payload: { title, toEmail, contactEmail, signature, html, text },
  });

  // 有正文或收件人时拦截关闭标签页；寄出成功后组件卸载，监听自然移除
  useUnloadGuard(text.trim().length > 0 || toEmail.trim().length > 0);

  const restoreDraft = useCallback(() => {
    const stored = readDraft(ownerId);
    if (stored === null) {
      setStoredDraftAt(null);
      return;
    }
    setTitle(stored.title);
    setToEmail(stored.toEmail);
    setContactEmail(stored.contactEmail);
    setSignature(stored.signature);
    setHtml(stored.html);
    setText(stored.text);
    setInitialHtml(stored.html.length > 0 ? stored.html : undefined);
    setStoredDraftAt(null);
    setEditorEpoch((value) => value + 1);
  }, [ownerId]);

  useEffect(() => {
    if (replyLoaded) return;
    if (replyTo === null) return;
    const letter = replyQuery.data;
    if (letter === undefined) return;
    setReplyLoaded(true);
    // 匿名信的 fromEmail 是「匿名访客」占位，不是有效邮箱，不能预填
    if (EMAIL_PATTERN.test(letter.fromEmail)) {
      setToEmail(letter.fromEmail);
    }
    const excerpt = letter.contentText.slice(0, 200);
    setInitialHtml(buildQuoteHtml(letter.letterNo, excerpt));
    setTitle(letter.title.length > 0 ? `回信：${letter.title}`.slice(0, 100) : '');
    setEditorEpoch((value) => value + 1);
  }, [replyTo, replyLoaded, replyQuery.data]);

  // 注册用户默认落款取昵称；回信或草稿恢复时不覆盖已填值
  useEffect(() => {
    if (!authenticated) return;
    if (signature.length > 0) return;
    const displayName = user?.displayName ?? '';
    if (displayName.length === 0) return;
    setSignature(displayName);
  }, [authenticated, signature, user?.displayName]);

  /** 编辑器内容变化。 */
  const handleEditorChange = useCallback((payload: EditorChangePayload) => {
    setHtml(payload.html);
    setText(payload.text);
  }, []);

  /** 提交：校验 → 发信 → 成功页。 */
  const handleSubmit = useCallback(
    async (event?: React.FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      setSubmitError(null);

      const nextErrors: Record<string, string> = {};
      if (!EMAIL_PATTERN.test(toEmail.trim())) nextErrors.toEmail = '请填写有效的收件邮箱';
      if (!authenticated && provideContactEmail) {
        if (contactEmail.trim().length === 0) nextErrors.contactEmail = '请填写联系邮箱，或关闭「提供联系邮箱」';
        else if (!EMAIL_PATTERN.test(contactEmail.trim())) nextErrors.contactEmail = '联系邮箱格式不正确';
      }
      if (text.trim().length === 0) nextErrors.body = '请写下正文';
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) return;

      try {
        const result = await createMutation.mutateAsync({
          toEmail: toEmail.trim(),
          contactEmail: !authenticated && provideContactEmail ? contactEmail.trim() : null,
          title: title.trim().length > 0 ? title.trim() : null,
          contentText: text,
          contentHtml: html.length > 0 ? html : null,
          signature: signature.trim().length > 0 ? signature.trim() : null,
          showEmail: authenticated ? showEmail : provideContactEmail,
          replyToLetterNo: replyTo,
          attachmentIds: attachments.map((item) => item.id),
        });
        navigate(`/sent/${encodeURIComponent(result.letterNo)}`, {
          state: {
            letterNo: result.letterNo,
            letterId: result.letterId,
            message: result.message,
            anonymous: !authenticated,
          },
        });
      } catch (error) {
        setSubmitError(readErrorMessage(error));
      }
    },
    [
      authenticated,
      contactEmail,
      createMutation,
      html,
      navigate,
      provideContactEmail,
      attachments,
      replyTo,
      showEmail,
      signature,
      text,
      title,
      toEmail,
    ],
  );

  const replyHint = useMemo(() => {
    if (replyTo === null) return null;
    if (replyQuery.isLoading) return '正在读取原信…';
    if (replyQuery.isError) return '原信读取失败，可直接填写收件邮箱。';
    return '已预填原信内容，回信将引用原文。';
  }, [replyTo, replyQuery.isError, replyQuery.isLoading]);

  const draftHint = useMemo(
    () => (storedDraftAt !== null ? `发现 ${formatDraftTime(storedDraftAt)} 的草稿` : null),
    [storedDraftAt],
  );

  // 有残留草稿时自动保存是暂停的（见 useDraft 的 enabled），此时报「未保存」是误导：
  // 用户当下关心的是「有东西可以恢复」，不是这一秒有没有落盘。
  const savedHint =
    storedDraftAt !== null
      ? '有待恢复的草稿'
      : savedAt !== null
        ? `已保存 ${formatNoteTime(savedAt)}`
        : '就绪';

  // 左栏收件人文件夹树：现有草稿存储只有当前槽位一份草稿（按身份分槽），
  // 故只有「当前草稿」这一张卡；按它的 toEmail 归入对应收件人，空则归「未指定」。
  const recipientFolders = useMemo(
    () => buildRecipientFolders([{ title, toEmail, text, savedAt: savedAt ?? new Date().toISOString() }]),
    [title, toEmail, text, savedAt],
  );
  // 当前草稿所属收件人键；无收件人归「未指定」
  const currentRecipientKey = recipientKeyOf(toEmail);
  // 选中文件夹跟随当前草稿：改收件人或切草稿后，高亮与中栏都指向草稿所属收件人
  useEffect(() => {
    setSelectedRecipient(currentRecipientKey);
  }, [currentRecipientKey]);

  // 折叠侧栏后维持既有折叠开关语义：写作态折叠时仍可从列表/顶部导航

  // 左栏只列真实文件夹（按 toEmail 分组，空归「未指定」）；中栏标题写该文件夹名
  const visibleFolders = recipientFolders;
  const listRecipientLabel = selectedRecipient === UNASSIGNED_KEY ? '未指定' : selectedRecipient;
  // 中栏只列当前选中收件人下的信件；存储只有一份当前草稿，它属于该收件人才显示
  const showCurrentInList = selectedRecipient === currentRecipientKey;

  // 写作态便签卡的时间：优先最近保存时间，无则当前时刻（跨日不重算，只读展示）
  const noteTime = formatNoteTime(savedAt ?? new Date().toISOString());
  // 摘要：正文前 ~20 字，单行省略；正文空时给当前位置提示「未填写」
  const noteExcerpt = text.replace(/\s+/g, ' ').trim().slice(0, 20);
  const noteTitle = title.trim().length > 0 ? title : '无标题信件';
  // 草稿恢复后「于」取保存日期，空稿取今天；只读，不在发布前伪造寄出日期
  const dateLabel = storedDraftAt !== null ? formatTodayLabel(new Date(storedDraftAt)) : initialDateRef.current;

  /** 工具条激活态：以适配器为准，适配器更换或选区变化时重算。 */
  const readPressed = useCallback((): Record<string, boolean> => {
    const adapter = adapterRef.current;
    if (adapter === null) return {};
    const next: Record<string, boolean> = {};
    for (const tool of TOOLS) {
      if (tool.toggle !== true) continue;
      next[tool.id] = adapter.isActive(tool.id);
    }
    return next;
  }, []);

  // 适配器就绪 / 切换：同步一次激活态
  const handleAdapterReady = useCallback(
    (adapter: EditorAdapter | null) => {
      adapterRef.current = adapter;
      setFormatState(adapter === null ? {} : readPressed());
      setAdapterReadyEpoch((value) => value + 1);
    },
    [readPressed],
  );

  const handleHistoryChange = useCallback((depth: { undo: number; redo: number }) => {
    setHistoryDepth((prev) => (prev.undo === depth.undo && prev.redo === depth.redo ? prev : depth));
  }, []);

  // 选区 / 文档变化时刷新激活态：selectionchange 覆盖键盘与鼠标选区
  useEffect(() => {
    const onSelection = (): void => {
      setFormatState(readPressed());
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, [readPressed]);

  /** 执行编辑器命令：标题栏格式工具条经适配器下发。 */
  const runCommand = useCallback(
    (command: EditorCommand): void => {
      const adapter = adapterRef.current;
      if (adapter === null) return;
      adapter.run(command);
      // 文档或挂起格式变化后立刻刷激活态（selectionchange 不一定触发）
      setFormatState(readPressed());
    },
    [readPressed],
  );

  /** 新建便签：有内容先确认，确认后清空并回到写作态。 */
  const handleNewNote = useCallback(() => {
    const dirty = title.trim().length > 0 || text.trim().length > 0 || toEmail.trim().length > 0
      || signature.trim().length > 0 || attachments.length > 0;
    if (dirty && !window.confirm('新建便签会清空当前草稿，确定继续？')) return;
    setTitle('');
    setToEmail('');
    setContactEmail('');
    setSignature('');
    setHtml('');
    setText('');
    setInitialHtml(undefined);
    setAttachments([]);
    setErrors({});
    setSubmitError(null);
    setMode('write');
    setMobilePane('editor');
    // 清空后重建编辑内核初始内容：LetterComposer 对同一实例只在首次挂载消费 initialHtml，
    // 因此新建通过 key 变化重建编辑器（旧内容已失去保留意义）。
    setEditorEpoch((value) => value + 1);
  }, [attachments, signature, text, title, toEmail]);

  // 残留草稿的恢复 / 丢弃：属于操作按钮，同样挂在标题栏，不占三栏
  const draftActions =
    storedDraftAt !== null && draftHint !== null ? (
      <span className={styles.draftActions}>
        <button type="button" className={styles.draftAction} onClick={restoreDraft}>
          恢复
        </button>
        <button type="button" className={styles.draftAction} onClick={() => setStoredDraftAt(null)}>
          丢弃
        </button>
      </span>
    ) : null;

  // 状态条：保存状态 · 字数 +（有残留草稿时）提示 + 恢复 / 丢弃
  const draftStatus = (
    <div className={styles.statusBar}>
      <p className={styles.statusText} role="status" aria-live="polite">
        <span className={styles.statusSaved}>{savedHint}</span>
        <span className={styles.statusSep} aria-hidden="true">·</span>
        <span className={styles.statusCount}>{countChars(text)} 字</span>
        {draftHint !== null ? (
          <>
            <span className={styles.statusSep} aria-hidden="true">·</span>
            <span className={styles.statusWhen}>{draftHint}</span>
          </>
        ) : null}
      </p>
      {draftActions}
    </div>
  );

  /** 写作 / 预览切换：全页只有这一份。有窗口标题栏时由标题栏经动作通道渲染；
   *  直接渲染（无窗口壳）时作为页内兜底那份。 */
  const modeTabs = (
    <div className={styles.tabs} role="tablist" aria-label="编辑模式">
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'write'}
        className={mode === 'write' ? styles.tabActive : styles.tab}
        onClick={() => setMode('write')}
      >
        写作
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'preview'}
        className={mode === 'preview' ? styles.tabActive : styles.tab}
        onClick={() => setMode('preview')}
      >
        预览
      </button>
    </div>
  );

  // ═══ 窗口标题栏工具条（备忘录顶栏）═══
  // 所有按钮都挂在窗口标题栏：写作 / 预览切换、格式、新建便签、左栏折叠、寄出。
  // 下方三栏区只放内容，不再出现任何页内按钮（开关型控件除外）。
  const formatButtons = TOOLS.map((tool) => {
    const isToggle = tool.toggle === true;
    const busy = createMutation.isPending || adapterRef.current === null;
    const disabled =
      busy ||
      (tool.id === 'undo' && historyDepth.undo === 0) ||
      (tool.id === 'redo' && historyDepth.redo === 0);
    const active = isToggle && formatState[tool.id] === true;
    return {
      id: tool.id,
      label: tool.label,
      glyph: tool.glyph,
      isToggle,
      active,
      disabled,
    };
  });

  const [formatOpen, setFormatOpen] = useState(false);
  const formatMenuRef = useRef<HTMLDivElement | null>(null);
  const formatTriggerRef = useRef<HTMLButtonElement | null>(null);

  // 写作 / 预览切换、草稿列表切换、进入只读预览时收起格式菜单
  useEffect(() => {
    if (mode !== 'write') setFormatOpen(false);
  }, [mode]);
  useEffect(() => {
    if (!formatOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (formatMenuRef.current?.contains(target) === true) return;
      if (formatTriggerRef.current?.contains(target) === true) return;
      setFormatOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setFormatOpen(false);
      // 窗口标题栏每次 notifyWindowActions 都整组替换节点，ref 此刻还指着刚卸载的旧按钮；
      // 用连字符转义写法取「当前的格式按钮」再还焦点。
      requestAnimationFrame(() => {
        const current = document.querySelector<HTMLButtonElement>('button[aria-label="格式"]');
        current?.focus();
      });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [formatOpen]);

  // 弹出菜单：打开时把焦点送进第一项，键盘可直接上下选
  useEffect(() => {
    if (!formatOpen) return;
    const first = formatMenuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    first?.focus();
  }, [formatOpen]);

  /**
   * 格式菜单：顶栏只留一个「格式」按钮，8 个格式命令收进弹出面板。
   * 窄窗口下顶栏不再被挤成竖排 / 截断；宽窗口也不再多占横向空间。
   */
  const formatMenu = (
    <div className={styles.formatMenu} ref={formatMenuRef}>
      <div className={styles.formatMenuRow} role="group" aria-label="文字格式">
        {formatButtons.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className={tool.active ? styles.toolButtonActive : styles.toolButton}
            aria-label={tool.label}
            aria-pressed={tool.isToggle ? tool.active : undefined}
            title={tool.label}
            disabled={tool.disabled}
            onClick={() => {
              runCommand(tool.id as EditorCommand);
              setFormatOpen(false);
            }}
          >
            <ToolGlyph glyph={tool.glyph} />
          </button>
        ))}
      </div>
    </div>
  );

  const toolbar = (
    <div className={styles.formatWrap}>
      <button
        ref={formatTriggerRef}
        type="button"
        className={formatOpen ? styles.formatTriggerOpen : styles.formatTrigger}
        aria-label="格式"
        aria-haspopup="dialog"
        aria-expanded={formatOpen}
        aria-controls="compose-format-menu"
        title="格式"
        disabled={false}
        onClick={() => setFormatOpen((open) => !open)}
      >
        格式
      </button>
      {formatOpen ? (
        <div
          id="compose-format-menu"
          className={styles.formatPopover}
          role="dialog"
          aria-label="格式"
          onKeyDown={(event) => {
            // 上下键在菜单项之间移动焦点，Esc 交给外层文档监听关闭
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const items = Array.from(
              formatMenuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
            );
            if (items.length === 0) return;
            event.preventDefault();
            const current = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'ArrowDown' ? current + 1 : current - 1;
            items[(next + items.length) % items.length].focus();
          }}
        >
          {formatMenu}
        </div>
      ) : null}
    </div>
  );

  const toolbarSlot = toolbar;

  // 新建便签：写作态始终可用；按钮已从列表头移到标题栏
  const newNoteButton = (
    <button
      type="button"
      className={styles.navNewFolder}
      onClick={handleNewNote}
      aria-label="新建便签"
      title="新建便签"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  );

  // 左栏折叠：写作态折收件人文件夹，预览态折预览侧栏，共用标题栏一个位置
  const leftCollapsed = mode === 'write' ? navCollapsed : !previewSideOpen;
  const leftColumnToggle = (
    <button
      type="button"
      className={styles.navToggle}
      aria-label={leftCollapsed ? (mode === 'write' ? '展开收件人文件夹' : '展开面板') : (mode === 'write' ? '收起收件人文件夹' : '收起面板')}
      aria-expanded={!leftCollapsed}
      aria-controls={mode === 'write' ? 'compose-recipient-folders' : undefined}
      onClick={() => {
        if (mode === 'write') setNavCollapsed((v) => !v);
        else setPreviewSideOpen((v) => !v);
      }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M9 5v14" />
      </svg>
    </button>
  );

  const sendButton =
    mode === 'preview' ? (
      <button
        type="button"
        className={styles.sendButton}
        disabled={createMutation.isPending}
        onClick={() => {
          void handleSubmit();
        }}
      >
        {createMutation.isPending ? '正在寄出…' : '寄出这封信'}
      </button>
    ) : null;

  // 窗口顶部右段动作：
  // - 写作态：空（新建 / 格式 / 写作·预览 在编辑区顶部标题条里）
  // - 预览态：写作/预览 tab + 寄出（右对齐）
  const windowActions =
    mode === 'preview' ? (
      <div className={`${styles.windowActions} ${styles.windowActionsPreview}`}>
        <span className={styles.actionsSpacer} />
        {modeTabs}
        {sendButton}
      </div>
    ) : null;

  // 窗口顶部左段：折叠按钮常驻最左。
  // 折叠 / 展开只换 aria 状态与图标，节点与槽位都不变，因此按钮不会跟着栏宽或
  // 右段内容漂移到最小化旁边（旧实现折叠后把它塞进右段，位置会跳到三键左侧）。
  const windowLeading = leftColumnToggle;

  // 经动作通道报给窗口层：标题栏渲染时调用 render 读最新 ref，页面 state 变化后
  // 用 notifyWindowActions 通知窗口层重渲染。注册只做一次（空依赖），避免
  // 注册 / 重渲染互相触发（实测 Maximum update depth exceeded）。
  const windowActionsRef = useRef(windowActions);
  windowActionsRef.current = windowActions;
  const windowLeadingRef = useRef(windowLeading);
  windowLeadingRef.current = windowLeading;
  useEffect(
    () =>
      registerWindowAction({
        windowId: 'compose',
        render: () => windowActionsRef.current,
        renderLeading: () => windowLeadingRef.current,
      }),
    [],
  );
  useEffect(() => {
    // 标题栏动作是惰性读 ref：页面 state 变化后通知窗口层重取，没有订阅者时
    // 只是刷新了快照引用，不触发任何重渲染（无窗口壳的单测/旧路由不受影响）。
    // formatOpen 也要列入：点「格式」只改这个 state，不通知的话标题栏里那份
    // aria-expanded / 弹出面板还停在 false。
    notifyWindowActions();
  }, [mode, navCollapsed, previewSideOpen, title, signature, toEmail, contactEmail, provideContactEmail, formatOpen, adapterReadyEpoch, formatState]);
  const tabsHosted = useWindowActionHosted('compose');

  const draftTitleFields = (
    <div className={isNarrow ? styles.navFootFieldsNarrow : styles.navFootFields}>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={isNarrow ? 'letter-title' : 'preview-letter-title'}>
          标题（选填）
        </label>
        <input
          id={isNarrow ? 'letter-title' : 'preview-letter-title'}
          className={styles.input}
          value={title}
          maxLength={100}
          placeholder="给这封信起个名字（选填）"
          onChange={(event) => setTitle(event.target.value)}
        />
        <p className={styles.hint}>不会印在信纸上</p>
      </div>
    </div>
  );

  return (
    <div className={styles.page} data-notes-page ref={pageRef}>

      {/* 无窗口壳时的兜底：页内不挂 AppWindow 顶部行，页内按同一顺序自绘一条
          （左段折叠常驻 + 预览态的 写作/预览 与寄出），保证直接渲染时入口不丢。 */}
      {tabsHosted ? null : (
        <div className={styles.fallbackBar}>
          {leftColumnToggle}
          <span className={styles.actionsSpacer} />
          {mode === 'preview' ? (
            <>
              {modeTabs}
              {sendButton}
            </>
          ) : null}
        </div>
      )}

      {/* 预览与写作同时挂载，用 hidden 切换：
          卸载 LetterComposer 会销毁编辑器内核状态，切回时内容与撤销栈全丢。
          两个视图都是「切换」而不是「追加」，[hidden] 在 global.css 里强制 display:none。 */}
      <div
        className={styles.body}
        data-mobile-pane={mobilePane}
        // 左栏折叠时中栏顶到窗口左缘，必须给折叠按钮让出位置，否则标题会压住按钮
        data-nav-collapsed={navCollapsed ? 'true' : undefined}
        hidden={mode !== 'write'}
      >
        {/* ═══ 写作态：整窗三栏（macOS 26 备忘录）═══
         * 三栏各自承担顶行的一段：左栏卡片顶是折叠按钮、中栏顶是「写信」、
         * 右栏顶是新建 / 格式 / 写作·预览。三段共用 --top-band-h 行带，
         * 因此按钮与标题同高同中线；行带下沿不画横向分割线，栏间只有竖向发丝线。
         * 折叠后左栏整栏隐藏，折叠按钮仍留在窗口顶部左段原位。
         * 右：正文列 = 编辑区顶行 + 正文 + 底部状态条（状态 + 恢复/丢弃） */}
        <form className={styles.notesForm} onSubmit={handleSubmit} noValidate>
          {/* 左栏折叠后整栏不进入可访问树。折叠按钮常驻窗口顶部左段
              （x 与卡片内边距对齐），卡片内不再重复渲染。 */}
          {navCollapsed ? null : (
            <aside className={styles.navSide} aria-label="收件人文件夹" ref={navSideRef}>
              <ul className={styles.navFolders} id="compose-recipient-folders">
                {visibleFolders.filter((folder) => folder.key !== UNASSIGNED_KEY).map((folder) => {
                  const active = folder.key === selectedRecipient;
                  return (
                    <li key={folder.key || 'unassigned'}>
                      <button
                        type="button"
                        className={active ? styles.navFolderActive : styles.navFolder}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => setSelectedRecipient(folder.key)}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        </svg>
                        <span className={styles.navFolderName}>{folder.label}</span>
                        <span className={styles.navFolderCount}>{folder.count}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>

            </aside>
          )}

          <section className={styles.noteList} aria-label="信件列表" ref={noteListRef}>
            {isNarrow ? draftTitleFields : null}
            <h2 className={styles.writeTitle}>写信</h2>
            <ul className={styles.noteCards}>
              <li>
                <button
                  type="button"
                  className={styles.noteCardActive}
                  aria-current="true"
                  onClick={() => setMobilePane('editor')}
                >
                  <span className={styles.noteCardTitle}>{noteTitle}</span>
                  <span className={styles.noteCardMeta}>
                    <span className={styles.noteCardTime}>{noteTime}</span>
                    <span className={styles.noteCardExcerpt}>
                      {noteExcerpt.length > 0 ? noteExcerpt : '无更多文本'}
                    </span>
                  </span>
                </button>
              </li>
            </ul>
            {isNarrow ? draftStatus : null}
          </section>

          <div className={styles.editorColumn}>
            {/* 编辑区顶部标题条：按中栏分界线左对齐（新建 → 格式），写作/预览切右端 */}
            {(
              <div className={styles.editorTopBar} data-compose-topbar>
                <div className={styles.editorTopStart}>
                  {newNoteButton}
                  {toolbarSlot}
                </div>
                {modeTabs}
              </div>
            )}
            <WritingRoom
              key={editorEpoch}
              onChange={handleEditorChange}
              onCharCount={setCharCount}
              onAdapterReady={handleAdapterReady}
              onHistoryChange={handleHistoryChange}
              initialHtml={initialHtml}
              bodyError={errors.body}
              disabled={createMutation.isPending}
              letterSize={letterSize}
              textareaRef={editorTextareaRef}
            />

            {isNarrow ? null : draftStatus}
            {submitError !== null ? (
              <p className={styles.error} role="alert">
                {submitError}
              </p>
            ) : null}
          </div>
          <OverlayScrollbars scrollRef={navSideRef} hostRef={pageRef} label="收件人文件夹滚动条" />
          <OverlayScrollbars scrollRef={noteListRef} hostRef={pageRef} label="信件列表滚动条" />
          <OverlayScrollbars scrollRef={editorTextareaRef} hostRef={pageRef} label="正文滚动条" />
        </form>
      </div>

      <div className={styles.previewBody} hidden={mode !== 'preview'}>
        <div className={styles.previewBodyRow}>
        {/* 侧栏折叠后整栏不进入可访问树；折叠 / 展开按钮只在窗口顶部左段 */}
        {previewSideOpen ? (
        <aside className={styles.previewSide}>
          <div className={styles.previewSideBody} ref={previewSideBodyRef}>
              <section
                className={styles.previewPane}
                id="side-panel-info"
                aria-label="信件信息"
              >
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="preview-letter-title">
                    标题
                  </label>
                  <input
                    id="preview-letter-title"
                    className={styles.input}
                    value={title}
                    maxLength={100}
                    placeholder="给这封信起个名字（选填）"
                    onChange={(event) => setTitle(event.target.value)}
                  />
                  <p className={styles.hint}>用于信箱与回信识别，不印在信纸上。</p>
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="preview-signature">
                    落款
                  </label>
                  <input
                    id="preview-signature"
                    className={styles.input}
                    value={signature}
                    maxLength={40}
                    title="落款署名，显示为发件人"
                    placeholder={authenticated ? '落款署名，默认取账号昵称' : '落款署名，留空则显示「匿名访客」'}
                    onChange={(event) => setSignature(event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="preview-from-email">
                    发件邮箱
                  </label>
                  <input id="preview-from-email" className={styles.input} value={fromEmail} readOnly />
                  {authenticated ? (
                    <>
                      <label className={styles.switchRow}>
                        <input
                          type="checkbox"
                          className={styles.switch}
                          checked={showEmail}
                          onChange={(event) => setShowEmail(event.target.checked)}
                        />
                        <span>在信中显示邮箱</span>
                      </label>
                      <p className={styles.hint}>
                        关闭后收件人看到落款昵称。登录状态下寄出的信仍会记入你的往来。
                      </p>
                    </>
                  ) : (
                    <>
                      <label className={styles.switchRow}>
                        <input
                          type="checkbox"
                          className={styles.switch}
                          checked={provideContactEmail}
                          onChange={(event) => setProvideContactEmail(event.target.checked)}
                        />
                        <span>提供联系邮箱</span>
                      </label>
                      <p className={styles.hint}>关闭后对方无法回复，你仍可用编号查信。</p>
                    </>
                  )}
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="preview-to-email">
                    收件邮箱 <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="preview-to-email"
                    className={styles.input}
                    type="email"
                    value={toEmail}
                    placeholder="name@example.com"
                    autoComplete="email"
                    aria-invalid={errors.toEmail !== undefined}
                    onChange={(event) => setToEmail(event.target.value)}
                  />
                </div>
                {!authenticated && provideContactEmail ? (
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="preview-contact-email">
                      联系邮箱 <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="preview-contact-email"
                      className={styles.input}
                      type="email"
                      value={contactEmail}
                      placeholder="让对方知道回信地址"
                      aria-invalid={errors.contactEmail !== undefined}
                      onChange={(event) => setContactEmail(event.target.value)}
                    />
                    <p className={styles.hint}>不创建账号，无收信箱权限。</p>
                    {errors.contactEmail !== undefined ? (
                      <p className={styles.error} id="contact-email-error" role="alert">
                        {errors.contactEmail}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
              <section
                className={styles.previewPane}
                id="side-panel-layout"
                aria-label="排版"
              >
                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>正文字体</legend>
                  <select
                    className={styles.fontSelect}
                    aria-label="正文字体"
                    value={letterFont}
                    onChange={(event) => setLetterFont(event.currentTarget.value as LetterFont)}
                  >
                    {(['印刷体', '手写体', '系统'] as const).map((group) => (
                      <optgroup key={group} label={group}>
                        {LETTER_FONT_OPTIONS.filter((option) => option.group === group).map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <p
                    className={styles.fontPreview}
                    style={{
                      fontFamily:
                        LETTER_FONT_OPTIONS.find((option) => option.value === letterFont)?.sampleFamily ??
                        'var(--font-sans)',
                    }}
                    aria-hidden="true"
                  >
                    见字如面
                  </p>
                </fieldset>

                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>
                    正文字号
                    <span className={styles.fieldValue}>{letterSize} px</span>
                  </legend>
                  <div className={styles.sizeSlider}>
                    <span className={styles.sizeSliderMark} aria-hidden="true">
                      {LETTER_SIZE_MIN}
                    </span>
                    <input
                      type="range"
                      className={styles.sizeRange}
                      min={LETTER_SIZE_MIN}
                      max={LETTER_SIZE_MAX}
                      step={LETTER_SIZE_STEP}
                      value={letterSize}
                      aria-label="正文字号"
                      aria-valuetext={`${letterSize} 像素`}
                      onChange={(event) => setLetterSize(Number(event.currentTarget.value))}
                    />
                    <span className={styles.sizeSliderMark} aria-hidden="true">
                      {LETTER_SIZE_MAX}
                    </span>
                  </div>
                </fieldset>

                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>
                    字距
                    <span className={styles.fieldValue}>{gapPxOf(letterGap, letterSize)} px</span>
                  </legend>
                  <div className={styles.sizeSlider}>
                    <span className={styles.sizeSliderMark} aria-hidden="true">
                      紧
                    </span>
                    <input
                      type="range"
                      className={styles.sizeRange}
                      min={LETTER_GAP_MIN}
                      max={LETTER_GAP_MAX}
                      step={LETTER_GAP_STEP}
                      value={letterGap}
                      aria-label="字距"
                      aria-valuetext={`${gapPxOf(letterGap, letterSize)} 像素`}
                      onChange={(event) => setLetterGap(Number(event.currentTarget.value))}
                    />
                    <span className={styles.sizeSliderMark} aria-hidden="true">
                      疏
                    </span>
                  </div>
                </fieldset>

                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>纸色</legend>
                  <div className={styles.paperGrid}>
                    {PAPER_TINTS.map((tint) => (
                      <label
                        key={tint.id}
                        className={paperTint === tint.id ? styles.paperOptionActive : styles.paperOption}
                        title={tint.name}
                      >
                        <input
                          type="radio"
                          name="paper-tint"
                          className={styles.fontRadio}
                          value={tint.id}
                          aria-label={tint.name}
                          checked={paperTint === tint.id}
                          onChange={() => setPaperTint(tint.id)}
                        />
                        <span
                          className={styles.paperSwatch}
                          style={{ borderColor: tint.tint, backgroundColor: tint.bgColor }}
                          aria-hidden="true"
                        />
                        <span className={styles.fontLabel}>{tint.name}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>框型</legend>
                  <div className={styles.sizeOptions}>
                    {FRAME_OPTIONS.map((option) => (
                      <label
                        key={option.id}
                        className={paperFrame === option.id ? styles.sizeOptionActive : styles.sizeOption}
                      >
                        <input
                          type="radio"
                          name="paper-frame"
                          className={styles.fontRadio}
                          value={option.id}
                          checked={paperFrame === option.id}
                          onChange={() => setPaperFrame(option.id)}
                        />
                        {option.name}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>界栏</legend>
                  <div className={styles.sizeOptions}>
                    {PATTERN_OPTIONS.map((option) => (
                      <label
                        key={option.id}
                        className={paperPattern === option.id ? styles.sizeOptionActive : styles.sizeOption}
                      >
                        <input
                          type="radio"
                          name="paper-pattern"
                          className={styles.fontRadio}
                          value={option.id}
                          checked={paperPattern === option.id}
                          onChange={() => setPaperPattern(option.id)}
                        />
                        {option.name}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset className={styles.fontField}>
                  <legend className={styles.label}>版式</legend>
                  <div className={styles.sizeOptions}>
                    {LETTER_LAYOUT_OPTIONS.map((option) => (
                      <label
                        key={option.value}
                        className={letterLayout === option.value ? styles.sizeOptionActive : styles.sizeOption}
                      >
                        <input
                          type="radio"
                          name="letter-layout"
                          className={styles.fontRadio}
                          value={option.value}
                          aria-label={option.label}
                          checked={letterLayout === option.value}
                          onChange={() => setLetterLayout(option.value)}
                        />
                        <span
                          className={
                            option.value === 'vertical' ? styles.layoutSampleVertical : styles.layoutSample
                          }
                        >
                          字
                        </span>
                        <span className={styles.fontLabel}>{option.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset className={styles.fontField} aria-label="每页列数">
                  <legend className={styles.label}>每页列数</legend>
                  <div className={`${styles.sizeOptions} ${styles.columnOptions}`}>
                    {COLUMN_COUNT_OPTIONS.map((option) => (
                      <label
                        key={option.value}
                        className={columnCount === option.value ? styles.sizeOptionActive : styles.sizeOption}
                      >
                        <input
                          type="radio"
                          name="letter-column-count"
                          className={styles.fontRadio}
                          value={option.value}
                          aria-label={`${option.label}·${option.hint}`}
                          checked={columnCount === option.value}
                          onChange={() => setColumnCount(option.value)}
                        />
                        <span className={styles.columnSample}>{option.label}</span>
                        <span className={styles.fontLabel}>{option.hint}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </section>
          </div>
        </aside>
        ) : null}
        <div className={styles.previewStage} ref={previewStageRef}>
          <LetterPaper
            contentHtml={html}
            contentText={text}
            signature={signature}
            createdAt={new Date().toISOString()}
            toEmail={toEmail.trim().length > 0 ? toEmail.trim() : '尚未填写收件邮箱'}
            letterSize={letterSize}
            letterLayout={letterLayout}
            columnCount={columnCount}
            letterGap={letterGap}
            paperId={paperId}
            size={paperSize}
            attachments={attachments.map((item) => ({
              id: item.id,
              url: item.url,
              name: item.name,
              mimeType: '',
              byteSize: 0,
              width: 0,
              height: 0,
            }))}
          />
          {submitError !== null ? (
            <p className={styles.error} role="alert">
              {submitError}
            </p>
          ) : null}
        </div>
        </div>
        <OverlayScrollbars scrollRef={previewSideBodyRef} hostRef={pageRef} label="侧栏滚动条" />
        <OverlayScrollbars scrollRef={previewStageRef} hostRef={pageRef} label="预览滚动条" />
      </div>

    </div>
  );
}

/** 草稿时间提示：只给到分钟，避免界面出现秒级跳动。 */
function formatDraftTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '上次';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 写作区（窗口化写作视图）：普通 Markdown 纯文本编辑。
 *
 * 旧版是「稿格」：LetterComposer 按每行 N 个字逐字排版、自绘光标、铺格纹背景。
 * 写作区现在只要流式编辑，正文是 Markdown 源文本（textarea 原生排版），
 * 格式命令（加粗 / 斜体 / 下划线 / 列表 / 引用）直接改写 Markdown 记号，
 * 预览时再由 markdownToHtml 转成服务端白名单内的 HTML。
 * 纸张网格只保留在预览侧的 LetterPaper（分页信纸）。
 */
interface WritingRoomProps {
  onChange: (payload: EditorChangePayload) => void;
  onCharCount: (count: number) => void;
  onAdapterReady: (adapter: EditorAdapter | null) => void;
  onHistoryChange: (depth: { undo: number; redo: number }) => void;
  initialHtml: string | undefined;
  bodyError: string | undefined;
  disabled: boolean;
  letterSize: LetterSize;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}

function WritingRoom({
  onChange,
  onCharCount,
  onAdapterReady,
  onHistoryChange,
  initialHtml,
  bodyError,
  disabled,
  letterSize,
  textareaRef,
}: WritingRoomProps) {
  // 字号沿用预览侧栏的「字号」设置，行高取 1.8 倍正文大小（可读的写作排版）
  const fontSize = Math.max(14, Math.min(36, letterSize || 19));
  return (
    <div className={styles.freeCanvas} data-pattern="blank">
      <MarkdownEditor
        initialHtml={initialHtml}
        onChange={onChange}
        bodyError={bodyError}
        disabled={disabled}
        fontSize={fontSize}
        lineHeight={1.8}
        hideToolbar
        onAdapterReady={onAdapterReady}
        onHistoryChange={onHistoryChange}
        onCharCount={onCharCount}
        textareaRef={textareaRef}
      />
    </div>
  );
}
