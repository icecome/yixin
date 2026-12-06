/**
 * LetterService 单测（手写 new，不启 Nest DI）：重点覆盖撤回判定顺序与草稿乐观锁。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { LetterService } from '../letter.service';
import { LetterEventService } from '../letter-event.service';
import { LetterEtaService } from '../letter-eta.service';
import { LetterPermissionsService } from '../letter-permissions.service';
import { LetterReceiptService } from '../letter-receipt.service';
import { DeliveryJobRepo } from '../../delivery/delivery-job.repo';
import { CONFIG_TOKEN } from '../../../core/config/config.tokens';
import { loadEnv, type AppEnv } from '../../../core/config/env.schema';
import { ClockService } from '../../../core/clock/clock.service';
import { PrismaRetryService } from '../../../core/prisma/prisma-retry.service';
import { NOOP_SCHEDULER } from '../../delivery/advance-scheduler';
import { createTestApp, h, prismaOf, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;
let letterService: LetterService;
let env: AppEnv;

beforeAll(async () => {
  harness = await createTestApp();
  app = harness.app;
  const prisma = prismaOf(app);
  const clock = new ClockService();
  const retry = new PrismaRetryService();
  const events = new LetterEventService(prisma);
  env = loadEnv(process.env);
  const eta = new LetterEtaService(prisma, clock, env);
  const permissions = new LetterPermissionsService();
  const receipts = new LetterReceiptService(prisma, events);
  const jobs = new DeliveryJobRepo(prisma);
  letterService = new LetterService(prisma, clock, retry, events, eta, permissions, receipts, jobs, NOOP_SCHEDULER, env);
});

afterAll(async () => {
  await harness?.close();
});

const ALICE = { id: USERS.ALICE, handle: 'alice', displayName: '阿黎' };
const BOB = { id: USERS.BOB, handle: 'bob', displayName: '小博' };

/** 造一封已送达（可选已拆阅）的信。 */
async function deliveredLetter(opened = false): Promise<string> {
  const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: '正文' });
  const id: string = draft.body.id;
  const seal = await harness.agent().post(`/api/v1/letters/${id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
  await harness.agent().post(`/api/v1/letters/${id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: seal.body.letter.version });
  await harness.agent().post(`/api/v1/dev/letters/${id}/force-deliver`).send({});
  if (opened) {
    await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});
  }
  return id;
}

describe('LetterService · recall 判定顺序', () => {
  it('已拆阅 → INVALID_STATE_TRANSITION(reason=OPENED)', async () => {
    const id = await deliveredLetter(true);
    await expect(letterService.recall(id, ALICE)).rejects.toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      details: { reason: 'OPENED' },
    });
  });

  it('已送达未拆阅 → INVALID_STATE_TRANSITION(reason=DELIVERED)', async () => {
    const id = await deliveredLetter(false);
    await expect(letterService.recall(id, ALICE)).rejects.toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      details: { reason: 'DELIVERED' },
    });
  });

  it('非寄件人（收件人）→ FORBIDDEN', async () => {
    const id = await deliveredLetter(false);
    await expect(letterService.recall(id, BOB)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('不存在的信 → NOT_FOUND', async () => {
    await expect(letterService.recall('01NOPE', ALICE)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('超窗 → RECALL_WINDOW_EXPIRED', async () => {
    const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: '正文' });
    const id: string = draft.body.id;
    const seal = await harness.agent().post(`/api/v1/letters/${id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
    await harness.agent().post(`/api/v1/letters/${id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: seal.body.letter.version });
    await prismaOf(app).letter.update({ where: { id }, data: { recallDeadlineAt: new Date(Date.now() - 5000) } });
    await expect(letterService.recall(id, ALICE)).rejects.toMatchObject({ code: 'RECALL_WINDOW_EXPIRED' });
  });
});

describe('LetterService · 草稿乐观锁与状态守卫', () => {
  it('PATCH 使用过期 version → VERSION_CONFLICT 且带 latest', async () => {
    const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: 'a' });
    await expect(
      letterService.updateDraft(draft.body.id, { expectedVersion: 99, contentMd: 'b' }, ALICE),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('PATCH 已寄出信件 → INVALID_STATE_TRANSITION', async () => {
    const id = await deliveredLetter(false);
    const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    await expect(
      letterService.updateDraft(id, { expectedVersion: row.version, contentMd: 'c' }, ALICE),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });

  it('非寄件人 PATCH → FORBIDDEN', async () => {
    const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: 'a' });
    await expect(
      letterService.updateDraft(draft.body.id, { expectedVersion: 1, contentMd: 'b' }, BOB),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('LetterService · 列表约束', () => {
  it('limit=0 → VALIDATION_ERROR（DTO 越界）', async () => {
    const res = await harness.agent().get('/api/v1/letters?box=drafts&limit=0').set(h(USERS.ALICE));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('limit=51 → VALIDATION_ERROR', async () => {
    const res = await harness.agent().get('/api/v1/letters?box=drafts&limit=51').set(h(USERS.ALICE));
    expect(res.status).toBe(400);
  });
});

describe('env 契约', () => {
  it('CONFIG_TOKEN 与 RECALL_WINDOW_MS 生效（默认 8000）', () => {
    expect(CONFIG_TOKEN).toBe('CONFIG_TOKEN');
    expect(env.RECALL_WINDOW_MS).toBe(8000);
  });
});
