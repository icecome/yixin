/**
 * 格式化工具（时间 / 倒计时 / 字数 / 状态文案）。
 * 全部为纯函数，便于单测。
 */
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.locale('zh-cn');
dayjs.extend(relativeTime);

/** ISO 字符串 → `MM-DD HH:mm`；null 安全。 */
export function formatDateTime(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso.length === 0) return '—';
  return dayjs(iso).format('MM-DD HH:mm');
}

/** ISO 字符串 → `YYYY-MM-DD HH:mm`。 */
export function formatFullDateTime(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso.length === 0) return '—';
  return dayjs(iso).format('YYYY-MM-DD HH:mm');
}

/** ISO 字符串 → `MM-DD`。 */
export function formatDate(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso.length === 0) return '—';
  return dayjs(iso).format('MM-DD');
}

/** 相对时间（如「3 天前」），null 安全。 */
export function formatFromNow(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso.length === 0) return '—';
  return dayjs(iso).fromNow();
}

/**
 * 秒数 → 中文倒计时文案。
 * 例：`1800` → `30:00`；`3661` → `1:01:01`；`0` → `00:00`。
 */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value: number): string => value.toString().padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * 秒数 → 自然中文（如「约 30 分钟」「约 2 小时」），用于 ETA 粗粒度展示。
 */
export function formatDurationChinese(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe < 60) return `${safe} 秒`;
  const minutes = Math.round(safe / 60);
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `约 ${hours} 小时`;
  const days = Math.round(hours / 24);
  return `约 ${days} 天`;
}

/** 统计中文字符数（码点计数，超长 emoji 也只算 1）。 */
export function countChars(text: string): number {
  // 容错：调用方可能从 innerText 取到 undefined（无布局环境）
  if (typeof text !== 'string') return 0;
  return Array.from(text).length;
}

/** 截断长文本（用于列表预览兜底）。 */
export function truncate(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return `${chars.slice(0, maxLength).join('')}…`;
}

/** 状态 → 中文文案。 */
const STATUS_LABELS: Record<string, string> = {
  DRAFT: '草稿',
  SEALED: '已封装',
  SENT: '在途中',
  IN_TRANSIT: '在途中',
  DELIVERED: '已送达',
  OPENED: '已拆阅',
  REPLIED: '已回信',
  RECALLED: '已撤回',
  FAILED: '投递失败',
  ARCHIVED: '已归档',
};

export function formatStatus(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** 信件事件类型 → 中文文案（页面时间线用）。 */
const EVENT_LABELS: Record<string, string> = {
  'letter.created': '写下草稿',
  'letter.sealed': '封装',
  'letter.unsealed': '退回编辑',
  'letter.sent': '寄出',
  'letter.opened': '被拆阅',
  'letter.replied': '收到回信',
  'letter.reply_drafted': '起草回信',
  'letter.recalled': '撤回',
  'delivery.transit': '在路上',
  'delivery.delivered': '送达',
};

export function formatEventType(type: string): string {
  return EVENT_LABELS[type] ?? type;
}

/** 信封类型 → 中文文案与说明。 */
export const ENVELOPE_LABELS: Record<string, { name: string; hint: string }> = {
  LINEN: { name: '亚麻纸', hint: '朴素温和，像日常的问候' },
  KRAFT: { name: '牛皮纸', hint: '沉一点的心事，适合长信' },
  WAX_SEAL: { name: '火漆封', hint: '郑重其事，值得被珍藏' },
};
