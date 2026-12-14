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
import type { EditorChangePayload } from '../../components/LetterComposer/types';
import { LetterPaper } from '../../components/LetterPaper/LetterPaper';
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
import {
  registerWindowAction,
  useWindowActionHosted,
} from '../../features/desktop/window-actions';
import { readDraft, useDraft, useUnloadGuard } from './useDraft';
import styles from './ComposePage.module.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 回信引用块的 HTML 模板。 */
function buildQuoteHtml(letterNo: string, excerpt: string): string {
  const safe = excerpt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<blockquote><p>${safe}</p></blockquote><p><br></p>`;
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
  const [sidePanel, setSidePanel] = useState<'draft' | 'info' | 'layout'>('draft');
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

  // 回信：按编号拉取原信，预填收件人与引用块
  const replyQuery = usePublicLetter(replyTo);

  const fromEmail = authenticated ? user?.email ?? '当前账号邮箱' : '匿名访客';
  const ownerId = authenticated ? user?.id ?? null : null;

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
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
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
  const savedHint = storedDraftAt !== null ? '有待恢复的草稿' : savedAt !== null ? '草稿已保存' : '尚未开始保存';

  /**
   * 「写作 / 预览」切换。
   *
   * 同一份节点渲染两处：窗口标题栏（经 window-actions 通道）与页头。
   * 标题栏已承接时页头自动隐藏，否则会出现两份切换。
   * 注册只在挂载期做一次：把注册依赖绑到 mode 或 hosted 上会让注册
   * 改变 hosted、再触发重渲染重新注册，实测撞上 Maximum update depth。
   */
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

  useEffect(() => registerWindowAction({ windowId: 'compose', render: () => modeTabs }), []);
  const tabsHosted = useWindowActionHosted('compose');

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>{replyTo !== null ? '回一封信' : '写一封信'}</h1>
        <div className={styles.headActions}>
          {tabsHosted ? null : modeTabs}
          <span className={styles.roleNote}>
            {authenticated ? `${fromEmail} 发信` : provideContactEmail ? '匿名访客发信' : '完全匿名发信'}
          </span>
        </div>
      </header>

      {replyHint !== null ? <p className={styles.replyHint}>{replyHint}</p> : null}

      {/* 预览与写作同时挂载，用 hidden 切换：
          卸载 LetterComposer 会销毁编辑器内核状态，切回时内容与撤销栈全丢。
          两个视图都是「切换」而不是「追加」，[hidden] 在 global.css 里强制 display:none。 */}
      <div className={styles.body} hidden={mode !== 'write'}>

        {/* 左侧栏在前、正文在后：参考 Typora 的「大纲 + 编辑区」结构。
            左侧栏承担草稿箱 / 信件信息 / 排版，正文区只负责写字。
            三块都用 <details> 折叠：写作长文时可以把非必要的块收起，
            把横向空间全让给正文。 */}
        {/* 左侧栏：三栏标签切换（对齐 Typora 的「文件 / 大纲」）。
            顶部一排标签、选中项带下划线；下方只渲染当前一栏。
            比折叠更适合窗口：同一时刻只占一个主题，不产生嵌套滚动。 */}
        <aside className={styles.side}>
          <form className={styles.sideCard} onSubmit={handleSubmit} noValidate>
            <div className={styles.sideTabs} role="tablist" aria-label="侧栏">
              {([
                { id: 'draft', label: '草稿箱' },
                { id: 'info', label: '信件信息' },
                { id: 'layout', label: '排版' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`side-tab-${tab.id}`}
                  aria-selected={sidePanel === tab.id}
                  aria-controls={`side-panel-${tab.id}`}
                  className={sidePanel === tab.id ? styles.sideTabActive : styles.sideTab}
                  onClick={() => setSidePanel(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div
              className={styles.sidePane}
              role="tabpanel"
              id="side-panel-draft"
              aria-labelledby="side-tab-draft"
              hidden={sidePanel !== 'draft'}
            >
            <section className={styles.pane} aria-label="草稿箱">
              <h3 className={styles.paneTitle}>草稿箱</h3>
              <div className={styles.draftBar} role="status">
                <span className={styles.draftState}>{savedHint}</span>
              </div>
              {draftHint !== null ? (
                <p className={styles.draftActions}>
                  <span className={styles.draftWhen}>{draftHint}</span>
                  <button type="button" className={styles.draftAction} onClick={restoreDraft}>
                    恢复
                  </button>
                  <button
                    type="button"
                    className={styles.draftAction}
                    onClick={() => setStoredDraftAt(null)}
                  >
                    丢弃
                  </button>
                </p>
              ) : null}
              <p className={styles.sideMeta}>
                <span className={styles.sideMetaCount}>{countChars(text)} 字</span>
                <span className={styles.sideMetaGrid}>
                  {sheetGrid.lines} {letterLayout === 'vertical' ? '列' : '行'} · 每{letterLayout === 'vertical' ? '列' : '行'} {sheetGrid.perLine} 字
                </span>
              </p>
            </section>

            </div>

            <div
              className={styles.sidePane}
              role="tabpanel"
              id="side-panel-info"
              aria-labelledby="side-tab-info"
              hidden={sidePanel !== 'info'}
            >
              <div className={styles.field}>
                <label className={styles.label} htmlFor="letter-title">
                  标题（选填）
                </label>
                <input
                  id="letter-title"
                  className={styles.input}
                  value={title}
                  maxLength={100}
                  placeholder="给这封信起个名字（选填）"
                  onChange={(event) => setTitle(event.target.value)}
                />
                <p className={styles.hint}>仅用于信箱与回信识别，不会印在信纸上。</p>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="signature">
                  落款
                </label>
                <input
                  id="signature"
                  className={styles.input}
                  value={signature}
                  maxLength={40}
                  placeholder={authenticated ? '默认取账号昵称' : '留空则显示「匿名访客」'}
                  onChange={(event) => setSignature(event.target.value)}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="from-email">
                  发件邮箱
                </label>
                <input id="from-email" className={styles.input} value={fromEmail} readOnly />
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
                <label className={styles.label} htmlFor="to-email">
                  收件邮箱 <span aria-hidden="true">*</span>
                </label>
                <input
                  id="to-email"
                  className={styles.input}
                  type="email"
                  value={toEmail}
                  placeholder="name@example.com"
                  autoComplete="email"
                  aria-invalid={errors.toEmail !== undefined}
                  aria-describedby={errors.toEmail !== undefined ? 'to-email-error' : undefined}
                  onChange={(event) => setToEmail(event.target.value)}
                />
                {errors.toEmail !== undefined ? (
                  <p className={styles.error} id="to-email-error" role="alert">
                    {errors.toEmail}
                  </p>
                ) : null}
              </div>

              {!authenticated && provideContactEmail ? (
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="contact-email">
                    联系邮箱 <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="contact-email"
                    className={styles.input}
                    type="email"
                    value={contactEmail}
                    placeholder="让对方知道回信地址"
                    aria-invalid={errors.contactEmail !== undefined}
                    aria-describedby={errors.contactEmail !== undefined ? 'contact-email-error' : undefined}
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

              <AttachmentPicker
                value={attachments}
                onChange={setAttachments}
                disabled={createMutation.isPending}
              />
            </div>

            <div
              className={styles.sidePane}
              role="tabpanel"
              id="side-panel-layout"
              aria-labelledby="side-tab-layout"
              hidden={sidePanel !== 'layout'}
            >
              {/* 字体改为下拉菜单：卡片式排不下 7 款（侧栏会出现滚动条），
                  且卡片只能给两个字做样张，毛笔字体看不出笔锋。
                  下拉项的样张用该字体自身渲染整句「见字如面」，
                  选中项的预览行也用它，切换后立刻能看到实际效果。 */}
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
                {/*
                 * 滑块而非三档：只限制最小 / 最大，中间任意整数可选。
                 * 几何内核的每条约束（charStep ≥ advance、内容总宽 ≤ 跨度 −
                 * SAFE_SLACK）都与字号是否连续无关，所以任意字号都不会重叠，
                 * 只有「每行字数」随字号连续变化。
                 */}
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
                {/*
                 * 字距是「字间空隙 / 字号」的比例，不是固定像素：换字号后
                 * 字距跟着等比缩放，观感不变。下限就是防重叠的物理下界
                 * （0.18em），因此无论怎么拖都不会让笔画交叠；调大只会让
                 * 每行排得少一些、格子更疏朗。
                 */}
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

              {/* 纸张拆三维：纸色 × 框型 × 界栏。
                  旧版是一维预设表，6 色 × 2 框型 = 14 张卡，侧栏因此出现
                  滚动条。三者本来正交——换颜色不该改框型，换框型不该改颜色——
                  拆开后卡片总数 7 + 3 + 2 = 12 个，但每行更紧凑、无滚动。 */}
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
            </div>

            {submitError !== null ? (
              <p className={styles.error} role="alert">
                {submitError}
              </p>
            ) : null}

            {/* 寄出固定在侧栏底部：三栏切换时任何一栏都能直接提交，
                不再随当前栏显隐（旧版把它藏在「信件信息」里，切到别的栏就找不到）。 */}
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={createMutation.isPending}>
                {createMutation.isPending ? '正在寄出…' : '寄出这封信'}
              </button>
            </div>
          </form>
        </aside>
        <div className={styles.freeColumn}>
          <FreeformRoom
            onChange={handleEditorChange}
            initialHtml={initialHtml}
            bodyError={errors.body}
            disabled={createMutation.isPending}
            letterSize={letterSize}
            letterLayout={letterLayout}
            columnCount={columnCount}
            letterGap={letterGap}
            paperId={paperId}
          />
        </div>
      </div>

      <div className={styles.previewBody} hidden={mode !== 'preview'}>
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
 * 稿格写作区（窗口化写作视图）。
 *
 * 宽度用 ResizeObserver 实测后作为 `freeSpan` 传下去：`fitFreeSheet` 只接受
 * 跨度作为输入，让它自己读 DOM 会形成「宽度 → 内容 → 宽度」的循环。
 * 格纹步长不在这里估算，而是由 LetterComposer 回传真值（onGridChange）——
 * 真实步进依赖实测字宽，页面侧算不出，两边各算一遍必然逐格漂移。
 */
const FALLBACK_SPAN = 900;

interface FreeformRoomProps {
  onChange: (payload: EditorChangePayload) => void;
  initialHtml: string | undefined;
  bodyError: string | undefined;
  disabled: boolean;
  letterSize: LetterSize;
  letterLayout: LetterLayout;
  columnCount: ColumnCount;
  letterGap: number;
  paperId: string;
}

function FreeformRoom({
  onChange,
  initialHtml,
  bodyError,
  disabled,
  letterSize,
  letterLayout,
  columnCount,
  letterGap,
  paperId,
}: FreeformRoomProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [span, setSpan] = useState(FALLBACK_SPAN);
  const [grid, setGrid] = useState<{ pitch: number; charStep: number; cellLead: number } | null>(null);

  useEffect(() => {
    const node = canvasRef.current;
    if (node === null) return;

    const read = (): void => {
      const style = window.getComputedStyle(node);
      // 竖排：书写轴是高度；横排：宽度。两种模式都只量书写轴。
      const vertical = letterLayout === 'vertical';
      const padStart = Number.parseFloat(vertical ? style.paddingTop : style.paddingLeft) || 0;
      const padEnd = Number.parseFloat(vertical ? style.paddingBottom : style.paddingRight) || 0;
      const raw = vertical ? node.clientHeight : node.clientWidth;
      const next = Math.max(120, Math.round(raw - padStart - padEnd));
      setSpan((prev) => (prev === next ? prev : next));
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    window.addEventListener('resize', read);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [letterLayout]);

  const handleGridChange = useCallback(
    (next: { pitch: number; charStep: number; cellLead: number }) => {
      setGrid((prev) =>
        prev !== null &&
        prev.pitch === next.pitch &&
        prev.charStep === next.charStep &&
        prev.cellLead === next.cellLead
          ? prev
          : next,
      );
    },
    [],
  );

  return (
    <div
      ref={canvasRef}
      className={styles.freeCanvas}
      data-pattern={grid === null ? 'blank' : paperPatternOf(paperId)}
      data-layout={letterLayout}
      style={
        grid === null
          ? undefined
          : ({
              '--rule-pitch': `${grid.pitch}px`,
              '--char-step': `${grid.charStep}px`,
              '--cell-lead': `${grid.cellLead}px`,
            } as React.CSSProperties)
      }
    >
      <div className={styles.freePaper}>
        <LetterComposer
          onChange={onChange}
          initialHtml={initialHtml}
          bodyError={bodyError}
          disabled={disabled}
          letterSize={letterSize}
          letterLayout={letterLayout}
          columnCount={columnCount}
          letterGap={letterGap}
          paperId={paperId}
          freeform
          compact
          freeSpan={span}
          scrollContainer={canvasRef}
          onGridChange={handleGridChange}
        />
      </div>
    </div>
  );
}

/** 从纸面 id 取界栏图案（纸色与框型在稿格里不参与）。 */
function paperPatternOf(paperId: string): string {
  const parts = paperId.split('-');
  const pattern = parts[parts.length - 1];
  return pattern === 'grid' || pattern === 'dot' || pattern === 'blank' ? pattern : 'ruled';
}
