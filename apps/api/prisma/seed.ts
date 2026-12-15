/**
 * 种子脚本：3 个用户 + 关系 + 1 封历史已送达信件（供 F-07 立即可测）。
 * 用法：pnpm db:reset
 */
import { PrismaClient } from '@prisma/client';
import { ulid } from 'ulid';
import bcrypt from 'bcryptjs';
import {
  DEV_RELATIONSHIPS,
  DEV_SEED_LETTERS,
  DEV_SEED_PASSWORD,
  DEV_USERS,
  ETA_RULE_VERSION,
  LetterEventType,
  TERMS_VERSION,
} from '@chisu/shared-types';
import { bootstrapEnv } from '../src/core/config/load-env';

// 与 api 启动同源：装载 .env 并回写 process.env，否则 Prisma 读不到 DATABASE_URL
bootstrapEnv();

const prisma = new PrismaClient();

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

async function main(): Promise<void> {
  const now = new Date();
  // 种子密码统一哈希（bcrypt；测试环境轮数用 4 加快速度）
  const seedRounds = Number(process.env.BCRYPT_ROUNDS ?? 4);
  const passwordHash = await bcrypt.hash(DEV_SEED_PASSWORD, Number.isFinite(seedRounds) ? seedRounds : 4);

  // ── 用户 ──
  for (const u of DEV_USERS) {
    const identity = {
      handle: u.handle,
      displayName: u.displayName,
      city: u.city,
      country: u.country,
      timezone: u.timezone,
      isSystem: u.isSystem,
      status: 'ACTIVE',
      email: u.email,
      // 系统笔友不可登录（无密码）
      passwordHash: u.isSystem ? null : passwordHash,
      avatarKey: u.avatarKey,
      interests: JSON.stringify(u.interests),
      writingStyle: u.writingStyle,
      termsAcceptedAt: u.isSystem ? null : now,
      termsVersion: u.isSystem ? null : TERMS_VERSION,
    };
    await prisma.user.upsert({
      where: { id: u.id },
      create: { id: u.id, ...identity },
      update: identity,
    });
  }

  // ── 关系（规范化配对 userAId < userBId）──
  for (const rel of DEV_RELATIONSHIPS) {
    const [userAId, userBId] = rel.userAId < rel.userBId ? [rel.userAId, rel.userBId] : [rel.userBId, rel.userAId];
    await prisma.relationship.upsert({
      where: { userAId_userBId: { userAId, userBId } },
      create: { id: rel.id, userAId, userBId, stage: rel.stage, letterCount: rel.letterCount },
      update: { stage: rel.stage, letterCount: rel.letterCount },
    });
  }

  // ── 历史已送达信件 ──
  for (const seed of DEV_SEED_LETTERS) {
    const sentAt = new Date(now.getTime() - seed.sentDaysAgo * DAY_MS);
    const etaAt = new Date(sentAt.getTime() + seed.etaHours * HOUR_MS);
    const inTransitAt = new Date(sentAt.getTime() + 1000);
    const deliveredAt = new Date(now.getTime() - seed.deliveredDaysAgo * DAY_MS);
    const sealedAt = new Date(sentAt.getTime() - 2 * 60 * 1000);
    const recallDeadlineAt = new Date(sentAt.getTime() + 30 * 60 * 1000);

    // 邮箱快照：新展示层按邮箱聚合往来，历史信件必须一并补上
    const senderEmail = DEV_USERS.find((u) => u.id === seed.senderId)?.email ?? null;
    const recipientEmail = DEV_USERS.find((u) => u.id === seed.recipientId)?.email ?? null;

    const etaSnapshot = JSON.stringify({
      etaAt: etaAt.toISOString(),
      baseHours: 24,
      baseReason: '初识',
      distanceHours: 6,
      distanceReason: '跨省',
      totalHours: 30,
      totalSeconds: 30 * 3600,
      formulaText: '初识 24h + 跨省 6h = 30h',
      ruleVersion: ETA_RULE_VERSION,
      envelopeExcluded: true,
      explainLines: [
        '关系阶段：初识（基础 24h）',
        '距离：上海 → 成都，跨省（+6h）',
        '信封类型仅表达心意，不影响送达时间',
      ],
    });

    await prisma.letter.upsert({
      where: { id: seed.id },
      create: {
        id: seed.id,
        senderId: seed.senderId,
        recipientId: seed.recipientId,
        replyToId: null,
        rootLetterId: seed.id,
        subject: seed.subject,
        contentMd: seed.contentMd,
        contentText: seed.contentMd,
        letterNo: seed.letterNo,
        fromEmail: senderEmail,
        toEmail: recipientEmail,
        fromAccountEmail: senderEmail,
        source: 'ACCOUNT',
        visibility: 'private',
        status: seed.status,
        version: 4,
        envelopeType: seed.envelopeType,
        etaAt,
        etaSnapshot,
        deliveryRuleSnapshot: JSON.stringify({
          ruleVersion: ETA_RULE_VERSION,
          recallWindowMs: 30 * 60 * 1000,
          etaScale: 1,
        }),
        recallDeadlineAt,
        sealedAt,
        sentAt,
        inTransitAt,
        deliveredAt,
        createdAt: new Date(sentAt.getTime() - 10 * 60 * 1000),
        updatedAt: deliveredAt,
      },
      update: {
        status: seed.status,
        deliveredAt,
        // 历史数据补编号与邮箱（迁移期兼容）
        letterNo: seed.letterNo,
        fromEmail: senderEmail,
        toEmail: recipientEmail,
        fromAccountEmail: senderEmail,
        contentText: seed.contentMd,
      },
    });

    // job（历史信已完成）
    await prisma.deliveryJob.upsert({
      where: { letterId: seed.id },
      create: {
        id: ulid(),
        letterId: seed.id,
        jobType: 'DELIVERY',
        runAt: etaAt,
        status: 'DONE',
        attempts: 1,
        lockedAt: deliveredAt,
        finishedAt: deliveredAt,
      },
      update: { status: 'DONE' },
    });

    // 版本快照
    await prisma.letterVersion.upsert({
      where: { letterId_version: { letterId: seed.id, version: 2 } },
      create: {
        id: ulid(),
        letterId: seed.id,
        version: 2,
        subject: seed.subject,
        contentMd: seed.contentMd,
        envelopeType: seed.envelopeType,
        reason: 'SEAL',
        createdAt: sealedAt,
      },
      update: {},
    });

    // 事件链（幂等键）
    const events = [
      { key: `letter:created:${seed.id}`, type: LetterEventType.LETTER_CREATED, at: new Date(sentAt.getTime() - 10 * 60 * 1000), payload: { actorRole: 'sender' } },
      { key: `letter:sealed:${seed.id}`, type: LetterEventType.LETTER_SEALED, at: sealedAt, payload: { from: 'DRAFT', to: 'SEALED' } },
      { key: `letter:sent:${seed.id}`, type: LetterEventType.LETTER_SENT, at: sentAt, payload: { from: 'SEALED', to: 'SENT' } },
      { key: `delivery:transit:${seed.id}`, type: LetterEventType.DELIVERY_TRANSIT, at: inTransitAt, payload: {} },
      { key: `delivery:delivered:${seed.id}`, type: LetterEventType.DELIVERY_DELIVERED, at: deliveredAt, payload: {} },
    ];
    for (const ev of events) {
      await prisma.letterEvent.upsert({
        where: { eventKey: ev.key },
        create: {
          id: ulid(),
          letterId: seed.id,
          type: ev.type,
          actorId: ev.type.startsWith('letter.') ? seed.senderId : null,
          eventKey: ev.key,
          payload: JSON.stringify(ev.payload),
          occurredAt: ev.at,
        },
        update: {},
      });
    }
  }

  const counts = {
    users: await prisma.user.count(),
    relationships: await prisma.relationship.count(),
    letters: await prisma.letter.count(),
    jobs: await prisma.deliveryJob.count(),
    events: await prisma.letterEvent.count(),
    versions: await prisma.letterVersion.count(),
  };
  // eslint-disable-next-line no-console
  console.log(`[seed] done ${JSON.stringify(counts)}`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[seed] failed', error);
    await prisma.$disconnect();
    process.exit(1);
  });
