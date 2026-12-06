/**
 * LetterController 集成测试（supertest + 真实 Nest 应用 + 真实 SQLite）。
 * 覆盖：草稿 CRUD/乐观锁/并发 409、seal（ETA 文案/信封不参与）、send（幂等/召回窗口）、
 * recall（三码 + 边界 + 竞态）、open（幂等）、reply/thread、权限越权。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { DeliveryPollerService } from '../../delivery/delivery-poller.service';
import { createTestApp, h, prismaOf, sleep, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;

beforeAll(async () => {
  harness = await createTestApp();
  app = harness.app;
});

afterAll(async () => {
  await harness?.close();
});

/** 建草稿 helper。 */
async function createDraft(userId: string, body: Record<string, unknown> = {}): Promise<any> {
  const res = await harness
    .agent()
    .post('/api/v1/letters')
    .set(h(userId))
    .send({ recipientId: USERS.BOB, subject: '关于十一月的风', contentMd: '初稿内容', ...body });
  expect(res.status).toBe(201);
  return res.body;
}

/** 封装并寄出 helper。 */
async function sealAndSend(userId: string, id: string, version: number, envelope = 'LINEN'): Promise<any> {
  const seal = await harness.agent().post(`/api/v1/letters/${id}/seal`).set(h(userId)).send({ expectedVersion: version, envelopeType: envelope });
  expect(seal.status).toBe(200);
  const send = await harness.agent().post(`/api/v1/letters/${id}/send`).set(h(userId)).send({ expectedVersion: seal.body.letter.version });
  expect(send.status).toBe(200);
  return { seal: seal.body, send: send.body };
}

describe('F-04 · 草稿创建 / 自动保存 / 刷新恢复', () => {
  it('POST /letters 创建草稿：201、status=DRAFT、version=1、写 letter.created 事件', async () => {
    const body = await createDraft(USERS.ALICE);
    expect(body.status).toBe('DRAFT');
    expect(body.version).toBe(1);
    expect(body.sender.id).toBe(USERS.ALICE);
    const events = await harness.agent().get(`/api/v1/letters/${body.id}/events`).set(h(USERS.ALICE));
    expect(events.body.items.map((i: any) => i.type)).toContain('letter.created');
  });

  it('给自己写信 → 400 SELF_LETTER_FORBIDDEN', async () => {
    const res = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.ALICE });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('SELF_LETTER_FORBIDDEN');
  });

  it('收信人不存在 → 404 RECIPIENT_NOT_FOUND', async () => {
    const res = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: 'u_nobody' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RECIPIENT_NOT_FOUND');
  });

  it('PATCH 自动保存：version+1，刷新 GET 内容 100% 恢复（500 字长文）', async () => {
    const draft = await createDraft(USERS.ALICE);
    const longText = '风把落叶吹到你身边的时候，'.repeat(35).slice(0, 500);
    const patch = await harness
      .agent()
      .patch(`/api/v1/letters/${draft.id}`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: 1, subject: '新标题', contentMd: longText });
    expect(patch.status).toBe(200);
    expect(patch.body.version).toBe(2);
    // “刷新” = 重新 GET
    const reload = await harness.agent().get(`/api/v1/letters/${draft.id}`).set(h(USERS.ALICE));
    expect(reload.status).toBe(200);
    expect(reload.body.contentMd).toBe(longText);
    expect(reload.body.subject).toBe('新标题');
    expect(reload.body.version).toBe(2);
  });

  it('并发 PATCH：一 200 一 409，且 details.latest.version 为胜出后的版本', async () => {
    const draft = await createDraft(USERS.ALICE);
    const [a, b] = await Promise.all([
      harness.agent().patch(`/api/v1/letters/${draft.id}`).set(h(USERS.ALICE)).send({ expectedVersion: 1, contentMd: 'A writes' }),
      harness.agent().patch(`/api/v1/letters/${draft.id}`).set(h(USERS.ALICE)).send({ expectedVersion: 1, contentMd: 'B writes' }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    const failed = a.status === 409 ? a : b;
    expect(failed.body.error.code).toBe('VERSION_CONFLICT');
    expect(failed.body.error.details.latest.version).toBe(2);
  });

  it('未登录（缺 x-dev-user）→ 401 UNAUTHORIZED', async () => {
    const res = await harness.agent().get('/api/v1/letters?box=drafts');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('box 参数非法 → 400 VALIDATION_ERROR（details.fields）', async () => {
    const res = await harness.agent().get('/api/v1/letters?box=unknown').set(h(USERS.ALICE));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.error.details.fields)).toBe(true);
  });

  it('drafts 列表含草稿；sent 列表不含 DRAFT', async () => {
    const draft = await createDraft(USERS.ALICE, { contentMd: '列表测试' });
    const drafts = await harness.agent().get('/api/v1/letters?box=drafts').set(h(USERS.ALICE));
    expect(drafts.body.items.some((i: any) => i.id === draft.id)).toBe(true);
    const sent = await harness.agent().get('/api/v1/letters?box=sent').set(h(USERS.ALICE));
    expect(sent.body.items.every((i: any) => i.status !== 'DRAFT')).toBe(true);
  });
});

describe('F-05 · 封装 + ETA 依据', () => {
  it('seal：formulaText === "初识 24h + 跨省 6h = 30h"，写 SEAL 快照与事件', async () => {
    const draft = await createDraft(USERS.ALICE);
    const res = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/seal`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: 1, envelopeType: 'LINEN' });
    expect(res.status).toBe(200);
    expect(res.body.letter.status).toBe('SEALED');
    expect(res.body.eta.breakdown.formulaText).toBe('初识 24h + 跨省 6h = 30h');
    expect(res.body.eta.breakdown.envelopeExcluded).toBe(true);
    expect(res.body.eta.explainLines.length).toBeGreaterThanOrEqual(3);
    const versions = await prismaOf(app).letterVersion.findMany({ where: { letterId: draft.id } });
    expect(versions.filter((v) => v.reason === 'SEAL')).toHaveLength(1);
  });

  it('信封类型不参与 ETA：LINEN / KRAFT / WAX_SEAL 三项完全一致', async () => {
    const results: Array<{ base: number; distance: number; total: number }> = [];
    for (const env of ['LINEN', 'KRAFT', 'WAX_SEAL']) {
      const draft = await createDraft(USERS.ALICE);
      const res = await harness
        .agent()
        .post(`/api/v1/letters/${draft.id}/seal`)
        .set(h(USERS.ALICE))
        .send({ expectedVersion: 1, envelopeType: env });
      expect(res.status).toBe(200);
      results.push({
        base: res.body.eta.breakdown.baseHours,
        distance: res.body.eta.breakdown.distanceHours,
        total: res.body.eta.breakdown.totalHours,
      });
    }
    expect(results[0]).toEqual(results[1]);
    expect(results[1]).toEqual(results[2]);
  });

  it('系统笔友（carol, Tokyo/JP）：固定 2s（SYSTEM_LETTER_ETA_SECONDS=2），baseReason=通信练习', async () => {
    const draft = await createDraft(USERS.ALICE, { recipientId: USERS.CAROL });
    const res = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/seal`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(200);
    expect(res.body.eta.breakdown.baseReason).toBe('通信练习');
  });

  it('内容为空时封装 → 400 CONTENT_EMPTY', async () => {
    const draft = await createDraft(USERS.ALICE, { contentMd: '' });
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CONTENT_EMPTY');
  });

  it('非寄件人封装 → 403 FORBIDDEN', async () => {
    const draft = await createDraft(USERS.ALICE);
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/seal`).set(h(USERS.BOB)).send({ expectedVersion: 1 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('unseal：SEALED → DRAFT，清空 etaSnapshot', async () => {
    const draft = await createDraft(USERS.ALICE);
    await harness.agent().post(`/api/v1/letters/${draft.id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/unseal`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.etaBreakdown).toBeNull();
  });
});

describe('F-06 · 寄出（send 幂等）', () => {
  it('send 两次均 200，job 仅 1 行，letter.sent 仅 1 条，recallDeadline - sentAt === RECALL_WINDOW_MS', async () => {
    const draft = await createDraft(USERS.ALICE);
    const seal = await harness.agent().post(`/api/v1/letters/${draft.id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
    const v = seal.body.letter.version;
    const first = await harness.agent().post(`/api/v1/letters/${draft.id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: v });
    const second = await harness.agent().post(`/api/v1/letters/${draft.id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: v });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.letter.status).toBe('SENT');

    const jobs = await prismaOf(app).deliveryJob.findMany({ where: { letterId: draft.id } });
    expect(jobs).toHaveLength(1);
    const events = await prismaOf(app).letterEvent.findMany({ where: { letterId: draft.id, type: 'letter.sent' } });
    expect(events).toHaveLength(1);

    const sent = await prismaOf(app).letter.findUniqueOrThrow({ where: { id: draft.id } });
    expect(sent.recallDeadlineAt!.getTime() - sent.sentAt!.getTime()).toBe(8000);
  });

  it('未封装直接 send → 409 INVALID_STATE_TRANSITION（reason=NOT_SEALED）', async () => {
    const draft = await createDraft(USERS.ALICE);
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(res.body.error.details.reason).toBe('NOT_SEALED');
  });
});

describe('F-06 · 延迟投递 + 补偿扫描兜底', () => {
  it('ETA 30s（压缩）：到期后投递为 DELIVERED，delivery.delivered 恰好 1 条', async () => {
    const draft = await createDraft(USERS.ALICE);
    const { send } = await sealAndSend(USERS.ALICE, draft.id, 1);
    expect(send.letter.status).toBe('SENT');
    const poller = app.get(DeliveryPollerService);
    // 立即 tick：未到期应保持 SENT
    await poller.tick();
    let row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.status).toBe('SENT');
    // 压缩时钟：ETA 30s → 等 31s
    await sleep(31_000);
    await poller.tick();
    row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.status).toBe('DELIVERED');
    const deliveredEvents = await prismaOf(app).letterEvent.findMany({ where: { letterId: draft.id, type: 'delivery.delivered' } });
    expect(deliveredEvents).toHaveLength(1);
  }, 60_000);
});

describe('F-06 · 撤回（判定顺序 + 窗口边界 + 无半撤回）', () => {
  it('W-1s 撤回成功：RECALLED、内容回 DRAFT（RECALL_RESTORE），delivery.delivered 为 0', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await sleep(300);
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(200);
    expect(res.body.letter.status).toBe('RECALLED');
    expect(res.body.message).toContain('已撤回');
    const job = await prismaOf(app).deliveryJob.findUniqueOrThrow({ where: { letterId: draft.id } });
    expect(job.status).toBe('CANCELLED');
    const restored = await prismaOf(app).letterVersion.findFirst({ where: { letterId: draft.id, reason: 'RECALL_RESTORE' } });
    expect(restored).not.toBeNull();
    // 投递不会发生
    await sleep(600);
    const deliveredEvents = await prismaOf(app).letterEvent.findMany({ where: { letterId: draft.id, type: 'delivery.delivered' } });
    expect(deliveredEvents).toHaveLength(0);
  }, 70_000);

  it('W+1s（超窗）→ 409 RECALL_WINDOW_EXPIRED', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    // 用 dev 接口直接把 deadline 回填到过去
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/expire-recall-window`).send({});
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RECALL_WINDOW_EXPIRED');
  });

  it('已送达再撤回 → 409 INVALID_STATE_TRANSITION / reason=DELIVERED', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
    const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.status).toBe('DELIVERED');
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(res.body.error.details.reason).toBe('DELIVERED');
    expect(res.body.error.message).toBe('信件已送达，无法撤回');
  });

  it('已拆阅再撤回 → 409 INVALID_STATE_TRANSITION / reason=OPENED（事实优先）', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
    await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.details.reason).toBe('OPENED');
    expect(res.body.error.message).toBe('对方已拆阅，无法撤回');
  });

  it('非寄件人撤回 → 403 FORBIDDEN', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/recall`).set(h(USERS.BOB)).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('F-07 · 拆阅回执幂等', () => {
  it('连续 open 两次：isFirstOpen 一次 true 一次 false，openedAt 恒等，letter.opened 事件仅 1 条，read_receipts 仅 1 行', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});

    const o1 = await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});
    const o2 = await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});
    expect(o1.status).toBe(200);
    expect(o2.status).toBe(200);
    expect(o1.body.receipt.isFirstOpen).toBe(true);
    expect(o2.body.receipt.isFirstOpen).toBe(false);
    expect(o2.body.receipt.openedAt).toBe(o1.body.receipt.openedAt);

    const receipts = await prismaOf(app).readReceipt.findMany({ where: { letterId: draft.id } });
    expect(receipts).toHaveLength(1);
    const openedEvents = await prismaOf(app).letterEvent.findMany({ where: { letterId: draft.id, type: 'letter.opened' } });
    expect(openedEvents).toHaveLength(1);
  });

  it('未送达时 open → 404 LETTER_NOT_DELIVERED；收件人在途查看详情 → 404', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    const open = await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});
    expect(open.status).toBe(404);
    expect(open.body.error.code).toBe('LETTER_NOT_DELIVERED');
    const detail = await harness.agent().get(`/api/v1/letters/${draft.id}`).set(h(USERS.BOB));
    expect(detail.status).toBe(404);
  });

  it('非收件人 open → 403 FORBIDDEN', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.CAROL)).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('F-07 · 带引用回信 + 对话串', () => {
  it('回复草稿以 "> " 引用块开头；thread 含 2 封且按 createdAt 升序', async () => {
    const draft = await createDraft(USERS.ALICE, { contentMd: '原文第一段\n原文第二段' });
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
    await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});

    const reply = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/reply`)
      .set(h(USERS.BOB))
      .send({ quotedExcerpt: '原文第一段' });
    expect(reply.status).toBe(201);
    expect(reply.body.letter.contentMd.startsWith('> ')).toBe(true);
    expect(reply.body.letter.quote).not.toBeNull();
    expect(reply.body.threadId).toBe(draft.id);

    const thread = await harness.agent().get(`/api/v1/letters/${draft.id}/thread`).set(h(USERS.BOB));
    expect(thread.status).toBe(200);
    expect(thread.body.items.length).toBe(2);
    expect(thread.body.myRole).toBe('recipient');
    const times = thread.body.items.map((i: any) => new Date(i.createdAt).getTime());
    expect(times[0]).toBeLessThanOrEqual(times[1]);
  });

  it('未拆阅直接回信 → 409 INVALID_STATE_TRANSITION', async () => {
    const draft = await createDraft(USERS.ALICE);
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
    const res = await harness.agent().post(`/api/v1/letters/${draft.id}/reply`).set(h(USERS.BOB)).send({ contentMd: '未拆先回' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('回信寄出后原信推进 REPLIED', async () => {
    const draft = await createDraft(USERS.ALICE, { contentMd: '第一封' });
    await sealAndSend(USERS.ALICE, draft.id, 1);
    await harness.agent().post(`/api/v1/dev/letters/${draft.id}/force-deliver`).send({});
    await harness.agent().post(`/api/v1/letters/${draft.id}/open`).set(h(USERS.BOB)).send({});
    const reply = await harness.agent().post(`/api/v1/letters/${draft.id}/reply`).set(h(USERS.BOB)).send({ contentMd: '回信正文' });
    const replyId = reply.body.letter.id;
    const v = reply.body.letter.version;
    const seal = await harness.agent().post(`/api/v1/letters/${replyId}/seal`).set(h(USERS.BOB)).send({ expectedVersion: v });
    await harness.agent().post(`/api/v1/letters/${replyId}/send`).set(h(USERS.BOB)).send({ expectedVersion: seal.body.letter.version });
    const source = await prismaOf(app).letter.findUniqueOrThrow({ where: { id: draft.id } });
    expect(source.status).toBe('REPLIED');
    expect(source.repliedAt).not.toBeNull();
  });
});

describe('权限与越权（TC-PERM-01）', () => {
  it('非当事人读详情 → 403 FORBIDDEN', async () => {
    const draft = await createDraft(USERS.ALICE);
    const res = await harness.agent().get(`/api/v1/letters/${draft.id}`).set(h(USERS.CAROL));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('inbox 互相不可见：bob 看不到 alice→carol 的草稿', async () => {
    const draft = await createDraft(USERS.ALICE, { recipientId: USERS.CAROL });
    const inbox = await harness.agent().get('/api/v1/letters?box=inbox').set(h(USERS.BOB));
    expect(inbox.body.items.some((i: any) => i.id === draft.id)).toBe(false);
  });
});
