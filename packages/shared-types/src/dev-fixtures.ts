/**
 * 开发环境种子常量（单一真源）：用户、关系、历史信件。
 * 由 apps/api/prisma/seed.ts 写入 SQLite。
 */
import type { EnvelopeType, LetterStatus } from './letter-status';

export interface DevSeedUser {
  id: string;
  handle: string;
  displayName: string;
  city: string | null;
  country: string | null;
  timezone: string;
  isSystem: boolean;
  /** F-01：种子账号邮箱（系统笔友为 null，不可登录） */
  email: string | null;
  /** F-02：插画头像预设 key */
  avatarKey: string | null;
  /** F-02：兴趣标签 */
  interests: readonly string[];
  /** F-02：写作风格自述 */
  writingStyle: string | null;
}

/** 种子账号统一密码（仅开发/测试环境使用）。 */
export const DEV_SEED_PASSWORD = 'chisu1234';

export const DEV_USERS: readonly DevSeedUser[] = [
  {
    id: 'u_alice',
    handle: 'alice',
    displayName: '阿黎',
    city: '上海',
    country: 'CN',
    timezone: 'Asia/Shanghai',
    isSystem: false,
    email: 'alice@chisu.test',
    avatarKey: 'fern',
    interests: ['阅读', '写信', '雨天'],
    writingStyle: '喜欢在晚上写长信，句子慢一点。',
  },
  {
    id: 'u_bob',
    handle: 'bob',
    displayName: '小博',
    city: '成都',
    country: 'CN',
    timezone: 'Asia/Shanghai',
    isSystem: false,
    email: 'bob@chisu.test',
    avatarKey: 'whale',
    interests: ['电影', '咖啡', '徒步'],
    writingStyle: '短句居多，喜欢讲路上遇到的事。',
  },
  {
    id: 'u_carol',
    handle: 'carol',
    displayName: '卡萝',
    city: 'Tokyo',
    country: 'JP',
    timezone: 'Asia/Tokyo',
    isSystem: true,
    email: null,
    avatarKey: 'crane',
    interests: ['诗歌', '植物'],
    writingStyle: null,
  },
] as const;

export const DEV_USER_IDS = {
  ALICE: 'u_alice',
  BOB: 'u_bob',
  CAROL: 'u_carol',
} as const;

/** 关系种子：(userAId < userBId 字符串序，规范化配对)。 */
export interface DevSeedRelationship {
  id: string;
  userAId: string;
  userBId: string;
  stage: 'ACQUAINTED' | 'FAMILIAR';
  letterCount: number;
}

export const DEV_RELATIONSHIPS: readonly DevSeedRelationship[] = [
  { id: 'rel_alice_bob', userAId: 'u_alice', userBId: 'u_bob', stage: 'ACQUAINTED', letterCount: 1 },
  { id: 'rel_bob_carol', userAId: 'u_bob', userBId: 'u_carol', stage: 'ACQUAINTED', letterCount: 0 },
] as const;

/** 历史信件种子（已送达，供 F-07 立即可测）。投递时间相对 now 回填。 */
export interface DevSeedLetter {
  id: string;
  senderId: string;
  recipientId: string;
  subject: string;
  contentMd: string;
  status: LetterStatus;
  envelopeType: EnvelopeType;
  /** 相对 seed 时刻的天数偏移（负数表示过去） */
  sentDaysAgo: number;
  etaHours: number;
  deliveredDaysAgo: number;
  /** 公共编号（新展示层的查询键） */
  letterNo: string;
}

export const DEV_SEED_LETTERS: readonly DevSeedLetter[] = [
  {
    id: '01JSEEDHISTORYLETTER0001',
    senderId: 'u_alice',
    recipientId: 'u_bob',
    subject: '关于十一月的风',
    contentMd:
      '小博，\n\n最近读到一句话：“风把落叶吹到你身边的时候，它已经走了很远。”\n上海的风这几天凉下来了，我想成都应该还是暖的。\n\n阿黎',
    status: 'DELIVERED',
    envelopeType: 'LINEN',
    sentDaysAgo: 3,
    etaHours: 30,
    deliveredDaysAgo: 1,
    letterNo: 'YX-20261207-SEED',
  },
] as const;
