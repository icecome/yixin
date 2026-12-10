/**
 * 公共信件与邮箱往来契约（本轮新增的展示层）。
 *
 * 与状态机的关系：
 * - 状态机（`letter-status.ts`）描述「信怎么走」，本文件描述「人怎么看」；
 * - 两者正交，`letterNo` 只是公共查询键，不参与状态流转；
 * - 公共视图刻意不暴露 permissions / events / thread / receipt，
 *   避免「凭编号看一封信」被扩展成「按邮箱翻别人的信箱」。
 */
import { normalizeEmail } from './auth';
/** 信件来源。 */
export const LetterSource = {
    /** 注册账号发出 */
    ACCOUNT: 'ACCOUNT',
    /** 匿名访客发出 */
    ANONYMOUS: 'ANONYMOUS',
};
export const LETTER_SOURCE_VALUES = Object.values(LetterSource);
/** 可见范围。 */
export const LetterVisibility = {
    PRIVATE: 'private',
    PUBLIC: 'public',
};
export const LETTER_VISIBILITY_VALUES = Object.values(LetterVisibility);
/** 信箱方向筛选。 */
export const MailDirection = {
    ALL: 'all',
    IN: 'in',
    OUT: 'out',
};
export const MAIL_DIRECTION_VALUES = Object.values(MailDirection);
/** 公共编号格式：YX-YYYYMMDD-XXXX（字母数字，排除易混字符）。 */
export const LETTER_NO_PATTERN = /^YX-\d{8}-[A-Z0-9]{4}$/;
/** 归一化编号时使用的字母表（排除 I / O / 0 / 1）。 */
export const LETTER_NO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/**
 * 编号归一化：去空白 + 大写。
 * 查询与写入都必须走这里，避免大小写与空格造成「编号存在但查不到」。
 */
export function normalizeLetterNo(raw) {
    return raw.replace(/\s+/g, '').toUpperCase();
}
/**
 * 往来键：双方邮箱规范化后按字典序拼接。
 * 用于「与某个地址的全部往来」，不参与权限判定。
 *
 * 邮箱归一复用 `auth.ts` 的 `normalizeEmail`（唯一实现，避免两套规则漂移）。
 */
export function buildThreadKey(a, b) {
    const first = normalizeEmail(a);
    const second = normalizeEmail(b);
    return first <= second ? `${first}|${second}` : `${second}|${first}`;
}
