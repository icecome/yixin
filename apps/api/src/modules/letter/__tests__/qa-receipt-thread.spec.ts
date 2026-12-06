/**
 * QA 独立用例（严过关）· F-07 拆阅回执幂等 + 带引用回信 + 对话串。
 *
 *   Q-OPN-01  连续三次 open：均 200，openedAt 完全一致，read_receipts 仅 1 行，
 *             letter.opened 事件仅 1 条，第 2/3 次 isFirstOpen=false
 *   Q-OPN-02  非收件人 open → 403 FORBIDDEN
 *   Q-OPN-03  未送达 open → 404 LETTER_NOT_DELIVERED
 *   Q-RPL-01  reply 到未送达的信 → 拒绝（409 INVALID_STATE_TRANSITION），不能静默成功
 *   Q-RPL-02  reply 继承 threadId / replyToId，rootLetterId 指向根信
 *   Q-RPL-03  非收件人 reply → 403
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { DeliveryService } from '../../delivery/delivery.service';
import { createTestApp, h, prismaOf, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;

beforeAll(async () => {
  harness = await createTestApp();
  app = harness.app;
});

afterAll(async () => {
  await harness?.close();
});

async function createDraft(recipientId = USERS.BOB): Promise<{ id: string; version: number }> {
  const res = await harness
    .agent()
    .post('/api/v1/letters')
    .set(h(USERS.ALICE))
    .send({ recipientId, subject: 'QA 回执', contentMd: '一封用于回执幂等验证的信。' });
  expect(res.status).toBe(201);
  return { id: res.body.id, version: res.body.version };
}

/** 新建 → 封装 → 寄出 → 强制送达，返回已 DELIVERED 的信 id。 */
async function createDelivered(): Promise<string> {
  const draft = await createDraft();
  const seal = await harness
    .agent()
    .post(`/api/v1/letters/${draft.id}/seal`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: draft.version });
  expect(seal.status).toBe(200);
  const send = await harness
    .agent()
    .post(`/api/v1/letters/${draft.id}/send`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: seal.body.letter.version });
  expect(send.status).toBe(200);
  const force = await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
  expect(force.status).toBe(200);
  // 双保险推进（force-deliver 已调过一次 advanceDelivery，这里再确认一次状态）
  await app.get(DeliveryService).advanceDelivery(draft.id);
  const detail = await harness.agent().get(`/api/v1/letters/${draft.id}`).set(h(USERS.ALICE));
  expect(detail.body.status).toBe('DELIVERED');
  return draft.id;
}

async function countReceipts(letterId: string): Promise<number> {
  return prismaOf(app).readReceipt.count({ where: { letterId } });
}

async function countOpenedEvents(letterId: string): Promise<number> {
  return prismaOf(app).letterEvent.count({ where: { letterId, type: 'letter.opened' } });
}

describe('QA · F-07 拆阅回执幂等', () => {
  it('Q-OPN-01 连续三次 open：openedAt 一致，仅 1 条回执 + 1 条事件', async () => {
    const id = await createDelivered();

    const first = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});
    expect(first.status).toBe(200);
    expect(first.body.receipt.isFirstOpen).toBe(true);
    expect(first.body.letter.status).toBe('OPENED');

    const second = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});
    const third = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});
    expect(second.status).toBe(200);
    expect(third.status).toBe(200);
    expect(second.body.receipt.isFirstOpen).toBe(false);
    expect(third.body.receipt.isFirstOpen).toBe(false);

    // openedAt 三次完全一致（严格幂等，保持首次时间）
    expect(second.body.receipt.openedAt).toBe(first.body.receipt.openedAt);
    expect(third.body.receipt.openedAt).toBe(first.body.receipt.openedAt);

    expect(await countReceipts(id)).toBe(1);
    expect(await countOpenedEvents(id)).toBe(1);
  });

  it('Q-OPN-02 非收件人 open → 403 FORBIDDEN', async () => {
    const id = await createDelivered();
    // carol 不是当事人
    const carol = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.CAROL)).send({});
    expect(carol.status).toBe(403);
    expect(carol.body.error.code).toBe('FORBIDDEN');
    // 寄件人 alice 也不是收件人
    const alice = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.ALICE)).send({});
    expect(alice.status).toBe(403);
  });

  it('Q-OPN-03 未送达 open → 404 LETTER_NOT_DELIVERED', async () => {
    const draft = await createDraft();
    const seal = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/seal`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: draft.version });
    const send = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/send`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: seal.body.letter.version });
    expect(send.status).toBe(200);
    expect(send.body.letter.status).toBe('SENT');

    // 尚未到期送达（test 环境 ETA 被压缩但仍需 advance；此处立刻 open 应 404）
    const open = await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});
    expect(open.status).toBe(404);
    expect(open.body.error.code).toBe('LETTER_NOT_DELIVERED');

    // 收件人此时也读不到详情（在途不可见 → 404）
    const detail = await harness.agent().get(`/api/v1/letters/${draft.id}`).set(h(USERS.BOB));
    expect(detail.status).toBe(404);
  });
});

describe('QA · F-07 带引用回信 + 对话串', () => {
  it('Q-RPL-01 reply 到未送达的信 → 拒绝（非静默成功）', async () => {
    const draft = await createDraft();
    const seal = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/seal`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: draft.version });
    await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/send`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: seal.body.letter.version });

    const reply = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/reply`)
      .set(h(USERS.BOB))
      .send({ contentMd: '试图抢在送达前回信' });
    // 既可能是 409（请先拆阅）也可能是 404（未送达不可见）——关键：绝不能是 2xx 静默成功
    expect([403, 404, 409]).toContain(reply.status);
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(reply.body.error?.code).toBeTruthy();
  });

  it('Q-RPL-02 reply 继承 threadId / replyToId，rootLetterId 指向根信', async () => {
    const id = await createDelivered();
    // bob 先拆阅
    const open = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});
    expect(open.status).toBe(200);

    const reply = await harness
      .agent()
      .post(`/api/v1/letters/${id}/reply`)
      .set(h(USERS.BOB))
      .send({ contentMd: '我也想起那阵风。' });
    expect(reply.status).toBe(201);
    expect(reply.body.threadId).toBe(id); // 原信是根
    expect(reply.body.sourceLetterId).toBe(id);
    expect(reply.body.letter.replyToId).toBe(id);
    expect(reply.body.letter.rootLetterId).toBe(id);
    expect(reply.body.letter.sender.id).toBe(USERS.BOB);
    expect(reply.body.letter.recipient.id).toBe(USERS.ALICE);
    expect(reply.body.letter.status).toBe('DRAFT');

    // 对话串：alice 视角应含原信 + 回信草稿（rootLetterId 相同），顺序 createdAt asc
    const thread = await harness.agent().get(`/api/v1/letters/${id}/thread`).set(h(USERS.ALICE));
    expect(thread.status).toBe(200);
    expect(thread.body.threadId).toBe(id);
    expect(thread.body.items.length).toBe(2);
    expect(thread.body.items[0].id).toBe(id);
    expect(thread.body.items[1].id).toBe(reply.body.letter.id);
  });

  it('Q-RPL-03 非收件人 reply → 403', async () => {
    const id = await createDelivered();
    await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});

    // carol 不是收件人
    const carol = await harness
      .agent()
      .post(`/api/v1/letters/${id}/reply`)
      .set(h(USERS.CAROL))
      .send({ contentMd: '越权回信' });
    expect(carol.status).toBe(403);
    expect(carol.body.error.code).toBe('FORBIDDEN');

    // 寄件人 alice 也不能对自己寄出的信回信
    const alice = await harness
      .agent()
      .post(`/api/v1/letters/${id}/reply`)
      .set(h(USERS.ALICE))
      .send({ contentMd: '寄件人越权回信' });
    expect(alice.status).toBe(403);
  });
});
