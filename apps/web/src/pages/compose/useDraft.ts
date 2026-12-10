/**
 * 写信页本地草稿。
 *
 * 为什么放本地而不是服务端：匿名用户没有账号归属，服务端草稿无从挂载；
 * 本地草稿对两种身份都生效，且不引入新的后端表与接口。
 * 注册用户跨设备同步属于后续能力，本 hook 不承担。
 *
 * 存储键按「匿名 / 账号」分开：同一浏览器里两种身份的草稿互不覆盖。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const DRAFT_VERSION = 1;
const SAVE_DEBOUNCE_MS = 1200;

/** 草稿载荷。字段与写信页表单一一对应，避免存整份组件状态。 */
export interface DraftPayload {
  title: string;
  toEmail: string;
  contactEmail: string;
  signature: string;
  html: string;
  text: string;
  savedAt: string;
}

interface StoredDraft extends DraftPayload {
  version: number;
}

/** 按身份生成存储键：登录态用账号 id，匿名单槽。 */
function draftKey(ownerId: string | null): string {
  return ownerId !== null ? `yixin-draft:${ownerId}` : 'yixin-draft:anonymous';
}

/** 读取草稿；不存在、版本不符或解析失败时返回 null。 */
export function readDraft(ownerId: string | null): DraftPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(draftKey(ownerId));
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraft>;
    if (parsed.version !== DRAFT_VERSION) return null;
    if (typeof parsed.html !== 'string' || typeof parsed.text !== 'string') return null;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      toEmail: typeof parsed.toEmail === 'string' ? parsed.toEmail : '',
      contactEmail: typeof parsed.contactEmail === 'string' ? parsed.contactEmail : '',
      signature: typeof parsed.signature === 'string' ? parsed.signature : '',
      html: parsed.html,
      text: parsed.text,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/** 清除草稿（寄出成功或用户主动丢弃）。 */
export function clearDraft(ownerId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(draftKey(ownerId));
  } catch {
    // 隐私模式下 localStorage 可能不可写；草稿能力降级，不影响发信
  }
}

export interface UseDraftOptions {
  /** 账号 id；匿名为 null */
  ownerId: string | null;
  /** 当前表单快照 */
  payload: Omit<DraftPayload, 'savedAt'>;
  /** 内容为空时不写草稿，避免残留空壳 */
  enabled: boolean;
}

/**
 * 草稿自动保存。
 *
 * 返回 `savedAt`（最近一次落盘时间，供界面提示）与 `discard()`。
 */
export function useDraft({ ownerId, payload, enabled }: UseDraftOptions): {
  savedAt: string | null;
  discard: () => void;
} {
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const payloadRef = useRef(payload);
  payloadRef.current = payload;

  useEffect(() => {
    if (!enabled) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const current = payloadRef.current;
      // 正文与收件人都空时不落盘：用户只是打开页面看了一眼
      if (current.text.trim().length === 0 && current.toEmail.trim().length === 0) return;
      const stamp = new Date().toISOString();
      try {
        window.localStorage.setItem(
          draftKey(ownerId),
          JSON.stringify({ version: DRAFT_VERSION, ...current, savedAt: stamp } satisfies StoredDraft),
        );
        setSavedAt(stamp);
      } catch {
        // 配额满或隐私模式：静默降级，不阻断写信
      }
    }, SAVE_DEBOUNCE_MS);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [enabled, ownerId, payload]);

  const discard = useCallback(() => {
    clearDraft(ownerId);
    setSavedAt(null);
  }, [ownerId]);

  return { savedAt, discard };
}

/**
 * 离开页面拦截：有未寄出内容时提示浏览器原生确认框。
 *
 * 只用 `beforeunload`：站内路由跳转由写信页自己的「返回首页」入口控制，
 * 不引入 useBlocker，避免与 react-router 的 data router 要求耦合。
 */
export function useUnloadGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const handler = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [active]);
}
