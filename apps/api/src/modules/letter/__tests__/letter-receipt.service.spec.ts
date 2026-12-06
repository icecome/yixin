/**
 * LetterReceiptService 单测：直接 new（不依赖 Nest DI），使用真实 SQLite 测试库。
 * 覆盖：首次开信 / 重复开信幂等 / 非收件人 / 未送达。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { LetterReceiptService } from '../letter-receipt.service';
import { LetterEventService } from '../letter-event.service';
import { DomainError } from '../../../core/errors/domain-error';
import { createTestApp, h, prismaOf, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;
let receiptService: LetterReceiptService;

beforeAll(async () => {
  harness = await createTestApp();
  app = harness.app;
  // 手写 new（不走 DI），验证 service 逻辑可独立测试
  const prisma = prismaOf(app);
  receiptService = new LetterReceiptService(prisma, new LetterEventService(prisma));
});

afterAll(async () => {
  await harness?.close();
});

/** 造一封已送达的信。 */
async function deliveredLetter(): Promise<string> {
  const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: '收据幂等测试' });
  const id: string = draft.body.id;
  const seal = await harness.agent().post(`/api/v1/letters/${id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
  await harness.agent().post(`/api/v1/letters/${id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: seal.body.letter.version });
  await harness.agent().post(`/api/v1/dev/letters/${id}/force-deliver`).send({});
  return id;
}

describe('LetterReceiptService · 回执幂等', () => {
  it('连续两次 open：openedAt 完全相同，事件仅 1 条，回执仅 1 行', async () => {
    const id = await deliveredLetter();
    const r1 = await receiptService.open(id, USERS.BOB, new Date());
    const r2 = await receiptService.open(id, USERS.BOB, new Date());
    expect(r1.isFirstOpen).toBe(true);
    expect(r2.isFirstOpen).toBe(false);
    expect(r2.openedAt.toISOString()).toBe(r1.openedAt.toISOString());
    const receipts = await prismaOf(app).readReceipt.findMany({ where: { letterId: id } });
    expect(receipts).toHaveLength(1);
    const events = await prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'letter.opened' } });
    expect(events).toBe(1);
  });

  it('非收件人 open → DomainError FORBIDDEN', async () => {
    const id = await deliveredLetter();
    await expect(receiptService.open(id, USERS.CAROL, new Date())).rejects.toMatchObject({
      code: 'FORBIDDEN',
      httpStatus: 403,
    });
  });

  it('未送达 open → DomainError LETTER_NOT_DELIVERED', async () => {
    const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: 'x' });
    const id: string = draft.body.id;
    const seal = await harness.agent().post(`/api/v1/letters/${id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
    await harness.agent().post(`/api/v1/letters/${id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: seal.body.letter.version });
    await expect(receiptService.open(id, USERS.BOB, new Date())).rejects.toMatchObject({
      code: 'LETTER_NOT_DELIVERED',
    });
  });

  it('不存在的信 → NOT_FOUND', async () => {
    await expect(receiptService.open('01NOPE', USERS.BOB, new Date())).rejects.toBeInstanceOf(DomainError);
  });
});
