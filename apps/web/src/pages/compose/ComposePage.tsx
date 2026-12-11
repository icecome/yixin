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
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { AttachmentPicker, type PickedAttachment } from '../../components/AttachmentPicker/AttachmentPicker';
import { LetterComposer } from '../../components/LetterComposer/LetterComposer';
import type { EditorChangePayload } from '../../components/LetterComposer/types';
import { LetterPaper } from '../../components/LetterPaper/LetterPaper';
import { readErrorMessage } from '../../lib/http';
import { LETTER_FONT_OPTIONS, useLetterFont } from '../../features/letter-font/use-letter-font';
import { useCharAdvance } from '../../features/letter-font/use-char-advance';
import { LETTER_LAYOUT_OPTIONS, useLetterLayout } from '../../features/letter-font/use-letter-layout';
import {
  DEFAULT_PAPER_ID,
  fitSheet,
  LETTER_FONT_SIZE_PX,
  PAPER_PRESETS,
  sizeOf,
  type PaperSize,
} from '../../lib/paper-preset';
import { LETTER_SIZE_OPTIONS, useLetterSize } from '../../features/letter-font/use-letter-size';
import { useCreatePublicLetter, usePublicLetter } from '../../features/letters/public-api';
import { useCurrentUser, useIsAuthenticated } from '../../features/session/use-session';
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
  const [sidePanel, setSidePanel] = useState<'info' | 'layout'>('info');
  const [paperId, setPaperId] = useState<string>(DEFAULT_PAPER_ID);
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  const [draftBanner, setDraftBanner] = useState<{ savedAt: string } | null>(null);

  // 纸张尺寸：由写作视图量出后回传，预览沿用同一个对象，切换视图纸张不跳。
  // 预览的工具栏更少，若各自按自身空间算，纸一定会变大。
  const [paperSize, setPaperSize] = useState<PaperSize>(() =>
    sizeOf(fitSheet(620, LETTER_FONT_SIZE_PX.md)),
  );
  const handleSizeChange = useCallback((next: PaperSize) => {
    setPaperSize((prev) =>
      prev.width === next.width && prev.height === next.height ? prev : next,
    );
  }, []);

  // 竖排的单字步进不等于字号，必须与写作视图量同一份，否则侧栏行列数与实际纸面不一致
  const charAdvance = useCharAdvance(
    LETTER_FONT_SIZE_PX[letterSize],
    letterLayout,
    'var(--font-letter)',
  );

  /** 当前纸面的网格：侧栏展示「几行 × 每行几字」。 */
  const sheetGrid = useMemo(
    () => fitSheet(paperSize.height, LETTER_FONT_SIZE_PX[letterSize], letterLayout, charAdvance),
    [paperSize, letterSize, letterLayout, charAdvance],
  );

  // 回信：按编号拉取原信，预填收件人与引用块
  const replyQuery = usePublicLetter(replyTo);

  const fromEmail = authenticated ? user?.email ?? '当前账号邮箱' : '匿名访客';
  const ownerId = authenticated ? user?.id ?? null : null;

  // 草稿：进页面先看有没有残留，有则提示恢复
  useEffect(() => {
    if (replyTo !== null) return; // 回信不复用旧草稿，避免引用块串味
    const stored = readDraft(ownerId);
    if (stored === null) return;
    setDraftBanner({ savedAt: stored.savedAt });
  }, [ownerId, replyTo]);

  const { savedAt } = useDraft({
    ownerId,
    enabled: draftBanner === null,
    payload: { title, toEmail, contactEmail, signature, html, text },
  });

  // 有正文或收件人时拦截关闭标签页；寄出成功后组件卸载，监听自然移除
  useUnloadGuard(text.trim().length > 0 || toEmail.trim().length > 0);

  const restoreDraft = useCallback(() => {
    const stored = readDraft(ownerId);
    if (stored === null) {
      setDraftBanner(null);
      return;
    }
    setTitle(stored.title);
    setToEmail(stored.toEmail);
    setContactEmail(stored.contactEmail);
    setSignature(stored.signature);
    setHtml(stored.html);
    setText(stored.text);
    setInitialHtml(stored.html.length > 0 ? stored.html : undefined);
    setDraftBanner(null);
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

  const draftHint = useMemo(() => {
    if (draftBanner === null) return null;
    return `发现 ${formatDraftTime(draftBanner.savedAt)} 的草稿`;
  }, [draftBanner]);

  const savedHint = savedAt !== null ? '草稿已保存' : null;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>{replyTo !== null ? '回一封信' : '写一封信'}</h1>
        <div className={styles.headActions}>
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
          <span className={styles.roleNote}>
            {authenticated ? `${fromEmail} 发信` : provideContactEmail ? '匿名访客发信' : '完全匿名发信'}
          </span>
        </div>
      </header>

      {replyHint !== null ? <p className={styles.replyHint}>{replyHint}</p> : null}

      {draftHint !== null ? (
        <div className={styles.draftBar} role="status">
          <span>{draftHint}</span>
          <button type="button" className={styles.draftAction} onClick={restoreDraft}>
            继续写
          </button>
          <button type="button" className={styles.draftAction} onClick={() => setDraftBanner(null)}>
            丢弃
          </button>
        </div>
      ) : null}

      {/* 预览与写作同时挂载，用 hidden 切换：
          卸载 LetterComposer 会销毁编辑器内核状态，切回时内容与撤销栈全丢。
          两个视图都是「切换」而不是「追加」，[hidden] 在 global.css 里强制 display:none。 */}
      <div className={styles.body} hidden={mode !== 'write'}>
        <div className={styles.composerColumn}>
          <LetterComposer
            title={title}
            onTitleChange={setTitle}
            onChange={handleEditorChange}
            initialHtml={initialHtml}
            bodyError={errors.body}
            disabled={createMutation.isPending}
            letterSize={letterSize}
            letterLayout={letterLayout}
            paperId={paperId}
            onSizeChange={handleSizeChange}
          />
        </div>

        <aside className={styles.side}>
          <form className={styles.sideCard} onSubmit={handleSubmit} noValidate>
            {/* 字数与网格：写在侧栏而不是纸张下方，纸张下方只留翻页器 */}
            <p className={styles.sideMeta}>
              <span className={styles.sideMetaCount}>{text.length} 字</span>
              <span className={styles.sideMetaGrid}>
                {sheetGrid.lines} {letterLayout === 'vertical' ? '列' : '行'} × {sheetGrid.perLine} 字
              </span>
            </p>

            <div className={styles.sideTabs} role="tablist" aria-label="侧栏设置">
              <button
                type="button"
                role="tab"
                aria-selected={sidePanel === 'info'}
                className={sidePanel === 'info' ? styles.sideTabActive : styles.sideTab}
                onClick={() => setSidePanel('info')}
              >
                信件信息
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidePanel === 'layout'}
                className={sidePanel === 'layout' ? styles.sideTabActive : styles.sideTab}
                onClick={() => setSidePanel('layout')}
              >
                排版
              </button>
            </div>

            <div className={styles.sideBody} hidden={sidePanel !== 'layout'}>
              <fieldset className={styles.fontField}>
                <legend className={styles.label}>正文字体</legend>
                <div className={styles.fontOptions}>
                  {LETTER_FONT_OPTIONS.map((option) => (
                    <label
                      key={option.value}
                      className={letterFont === option.value ? styles.fontOptionActive : styles.fontOption}
                    >
                      <input
                        type="radio"
                        name="letter-font"
                        className={styles.fontRadio}
                        value={option.value}
                        checked={letterFont === option.value}
                        onChange={() => setLetterFont(option.value)}
                      />
                      <span className={styles.fontSample} style={{ fontFamily: option.sampleFamily }}>
                        见字如面
                      </span>
                      <span className={styles.fontLabel}>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className={styles.fontField}>
                <legend className={styles.label}>正文字号</legend>
                <div className={styles.sizeOptions}>
                  {LETTER_SIZE_OPTIONS.map((option) => (
                    <label
                      key={option.value}
                      className={letterSize === option.value ? styles.sizeOptionActive : styles.sizeOption}
                    >
                      <input
                        type="radio"
                        name="letter-size"
                        className={styles.fontRadio}
                        value={option.value}
                        aria-label={`${option.label}号`}
                        checked={letterSize === option.value}
                        onChange={() => setLetterSize(option.value)}
                      />
                      <span className={styles.sizeSample} style={{ fontSize: option.sampleSize }}>
                        字
                      </span>
                      <span className={styles.fontLabel}>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className={styles.fontField}>
                <legend className={styles.label}>纸张</legend>
                <div className={styles.paperGrid}>
                  {PAPER_PRESETS.map((preset) => (
                    <label
                      key={preset.id}
                      className={paperId === preset.id ? styles.paperOptionActive : styles.paperOption}
                      title={preset.name}
                    >
                      <input
                        type="radio"
                        name="paper-preset"
                        className={styles.fontRadio}
                        value={preset.id}
                        aria-label={preset.name}
                        checked={paperId === preset.id}
                        onChange={() => setPaperId(preset.id)}
                      />
                      <span
                        className={styles.paperSwatch}
                        style={{
                          borderColor: preset.tint,
                          borderWidth: preset.frame === 'double' ? 3 : 2,
                          backgroundColor: preset.bgColor,
                          boxShadow:
                            preset.frame === 'double'
                              ? `inset 0 0 0 1px ${preset.tint}`
                              : undefined,
                        }}
                        aria-hidden="true"
                      />
                      <span className={styles.fontLabel}>{preset.name}</span>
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
            </div>

            <div className={styles.sideBody} hidden={sidePanel !== 'info'}>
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

            {submitError !== null ? (
              <p className={styles.error} role="alert">
                {submitError}
              </p>
            ) : null}

            {/* 寄出只在「信件信息」页出现：排版页只调样式，不放提交动作 */}
            {sidePanel === 'info' ? (
              <div className={styles.actions}>
                <button type="submit" className={styles.primary} disabled={createMutation.isPending}>
                  {createMutation.isPending ? '正在寄出…' : '寄出这封信'}
                </button>
              </div>
            ) : null}

            {savedHint !== null ? <p className={styles.hint}>{savedHint}</p> : null}
          </form>
        </aside>
      </div>

      <div className={styles.previewBody} hidden={mode !== 'preview'}>
        <LetterPaper
          title={title}
          contentHtml={html}
          contentText={text}
          signature={signature}
          createdAt={new Date().toISOString()}
          toEmail={toEmail.trim().length > 0 ? toEmail.trim() : '尚未填写收件邮箱'}
          letterSize={letterSize}
          letterLayout={letterLayout}
          paperId={paperId}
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
