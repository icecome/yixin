/**
 * QA 独立用例（严过关）· F-06 撤回边界与错误码判定顺序。
 *
 * 目的：不复用工程师既有断言，独立证明以下事实（全部走真实 Nest + supertest + SQLite）：
 *   Q-REC-01  W-1s（窗口内）撤回成功 → RECALLED，delivery.delivered 事件 = 0 条
 *   Q-REC-02  W（t == deadline，`<=` 语义）撤回成功 → RECALLED
 *   Q-REC-03  W+1s（超窗）撤回失败 → 409 RECALL_WINDOW_EXPIRED
 *   Q-REC-04  已拆阅后撤回 → 409 INVALID_STATE_TRANSITION，details.reason = 'OPENED'
 *   Q-REC-05  已送达但未拆阅撤回 → 409 INVALID_STATE_TRANSITION，details.reason = 'DELIVERED'
 *   Q-REC-06  未封装直接 send → 409 INVALID_STATE_TRANSITION，details.reason = 'NOT_SEALED'
 *   Q-REC-07  非寄件人 send / 非寄件人 recall → 403 FORBIDDEN
 *   Q-REC-08  撤回后 job = CANCELLED，且再推进投递仍为 RECALLED（双保险）
 *
 * 时间控制策略：本套件**不用**电墙时钟等待。所有「窗口内 / 恰好 W / 超窗」场景通过
 * 直接改写 `letters.recall_deadline_at` 构造（等价于在指定时刻调用 recall）。
 * 因为 recall 的判定只比较「服务端 now」与「recallDeadlineAt」，故可精确复现 t==W。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { isRecallable } from '@chisu/shared-types';
import { ClockService } from '../../../core/clock/clock.service';
import { DeliveryService } from '../../delivery/delivery.service';
import { LetterService } from '../letter.service';
import { createTestApp, h, prismaOf, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;

const RECALL_WINDOW_MS = 8000; // 与 test-app 默认一致

beforeAll(async () => {
  harness = await createTestApp();
  app = harness.app;
});

afterAll(async () => {
  await harness?.close();
});

/** 新建草稿（alice → bob）。 */
async function createDraft(): Promise<{ id: string; version: number }> {
  const res = await harness
    .agent()
    .post('/api/v1/letters')
    .set(h(USERS.ALICE))
    .send({ recipientId: USERS.BOB, subject: 'QA 撤回边界', contentMd: '窗外的风把稿纸吹得哗哗响。' });
  expect(res.status).toBe(201);
  return { id: res.body.id, version: res.body.version };
}

/** 封装 + 寄出，返回 { id, sentVersion }。 */
async function sealAndSend(): Promise<{ id: string }> {
  const draft = await createDraft();
  const seal = await harness
    .agent()
    .post(`/api/v1/letters/${draft.id}/seal`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: draft.version, envelopeType: 'LINEN' });
  expect(seal.status).toBe(200);
  const send = await harness
    .agent()
    .post(`/api/v1/letters/${draft.id}/send`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: seal.body.letter.version });
  expect(send.status).toBe(200);
  expect(send.body.letter.status).toBe('SENT');
  return { id: draft.id };
}

/**
 * 把某一封信的 recall_deadline_at 改成指定时间（用来精确构造边界时刻）。
 * 这属于「测试装置」直接操作数据库，不改动被测业务代码。
 */
async function setRecallDeadline(letterId: string, at: Date): Promise<void> {
  await prismaOf(app).letter.update({ where: { id: letterId }, data: { recallDeadlineAt: at } });
}

/** 统计某封信的某类事件条数。 */
async function countEvents(letterId: string, type: string): Promise<number> {
  return prismaOf(app).letterEvent.count({ where: { letterId, type } });
}

/** 读取投递 job 状态。 */
async function jobStatus(letterId: string): Promise<string | null> {
  const job = await prismaOf(app).deliveryJob.findUnique({ where: { letterId } });
  return job?.status ?? null;
}

describe('QA · F-06 撤回窗口边界（W-1s / W / W+1s）', () => {
  it('Q-REC-01 W-1s 撤回成功：RECALLED，delivery.delivered = 0 条', async () => {
    const { id } = await sealAndSend();
    const now = new Date();
    // 截止时间 = now + 1s → 当前时刻严格早于 deadline（W-1s 语义）
    await setRecallDeadline(id, new Date(now.getTime() + 1000));

    const res = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(200);
    expect(res.body.letter.status).toBe('RECALLED');
    expect(await jobStatus(id)).toBe('CANCELLED');
    expect(await countEvents(id, 'delivery.delivered')).toBe(0);
  });

  it('Q-REC-02 W（t == deadline）撤回成功：`<=` 语义', async () => {
    const clock = app.get(ClockService);

    // 说明：HTTP 往返有毫秒级延迟，若把 now 精确设为 == deadline 后发请求，
    // 服务端真正比较时 now 往往已 > deadline（这是测试测量噪声，不是源码 bug —— 已用直连服务验证）。
    // 因此这里用两种互补方式锁 `<=`：
    //  (a) 「冻结 now == deadline」直连 LetterService.recall（无 HTTP 延迟）→ 期望成功；
    //  (b) HTTP 路径下把 now 设在 deadline - 50ms（延迟仍在窗口内）→ 期望成功，
    //      且把 now 设在 deadline + 50ms → 期望超窗，证明确实是窗口比较而非开放。
    const deadline = new Date(Date.now() + 60_000);

    // (a) 直连：now 精确 == deadline
    const a = await sealAndSend();
    await setRecallDeadline(a.id, deadline);
    clock.setOffset(deadline.getTime() - Date.now());
    const svc = app.get(LetterService);
    const direct = await svc.recall(a.id, { id: USERS.ALICE, handle: 'alice', displayName: '阿黎' } as never);
    expect(direct.letter.status).toBe('RECALLED');
    expect(await jobStatus(a.id)).toBe('CANCELLED');

    // (b) HTTP：now == deadline - 50ms → 成功
    const b = await sealAndSend();
    await setRecallDeadline(b.id, deadline);
    clock.setOffset(deadline.getTime() - 50 - Date.now());
    const httpOk = await harness.agent().post(`/api/v1/letters/${b.id}/recall`).set(h(USERS.ALICE)).send({});
    clock.resetOffset();
    expect(httpOk.status).toBe(200);
    expect(httpOk.body.letter.status).toBe('RECALLED');

    // (c) HTTP：now == deadline + 50ms → 超窗
    const c = await sealAndSend();
    await setRecallDeadline(c.id, deadline);
    clock.setOffset(deadline.getTime() + 50 - Date.now());
    const httpOver = await harness.agent().post(`/api/v1/letters/${c.id}/recall`).set(h(USERS.ALICE)).send({});
    clock.resetOffset();
    expect(httpOver.status).toBe(409);
    expect(httpOver.body.error.code).toBe('RECALL_WINDOW_EXPIRED');

    // (d) 纯函数层毫秒级确认 `<=`
    expect(
      isRecallable({
        status: 'SENT',
        openedAt: null,
        deliveredAt: null,
        recallDeadlineAt: deadline,
        now: new Date(deadline.getTime()),
      }),
    ).toBe(true);
    expect(
      isRecallable({
        status: 'SENT',
        openedAt: null,
        deliveredAt: null,
        recallDeadlineAt: deadline,
        now: new Date(deadline.getTime() + 1),
      }),
    ).toBe(false);
  });

  it('Q-REC-03 W+1s 超窗：409 RECALL_WINDOW_EXPIRED，状态仍是 SENT', async () => {
    const { id } = await sealAndSend();
    await setRecallDeadline(id, new Date(Date.now() - 1000));

    const res = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RECALL_WINDOW_EXPIRED');

    const detail = await harness.agent().get(`/api/v1/letters/${id}`).set(h(USERS.ALICE));
    expect(detail.body.status).toBe('SENT');
    expect(await jobStatus(id)).toBe('PENDING');
    expect(RECALL_WINDOW_MS).toBe(8000); // 提示：窗口由 env 配置，本套件为 8s
  });
});

describe('QA · F-06 撤回错误码判定顺序（事实优先）', () => {
  it('Q-REC-04 已拆阅后撤回：409 INVALID_STATE_TRANSITION + details.reason=OPENED', async () => {
    const { id } = await sealAndSend();
    // 用 dev 加速把信推到 DELIVERED，再由收件人 bob 拆阅
    const force = await harness.agent().post(`/api/v1/dev/letters/${id}/force-deliver`).send({});
    expect(force.status).toBe(200);
    await app.get(DeliveryService).advanceDelivery(id);

    const open = await harness.agent().post(`/api/v1/letters/${id}/open`).set(h(USERS.BOB)).send({});
    expect(open.status).toBe(200);
    expect(open.body.letter.status).toBe('OPENED');

    const recall = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    expect(recall.status).toBe(409);
    expect(recall.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(recall.body.error.details.reason).toBe('OPENED');
    expect(recall.body.error.message).toContain('已拆阅');
  });

  it('Q-REC-05 已送达但未拆阅撤回：409 + details.reason=DELIVERED（送达即关窗）', async () => {
    const { id } = await sealAndSend();
    const force = await harness.agent().post(`/api/v1/dev/letters/${id}/force-deliver`).send({});
    expect(force.status).toBe(200);
    await app.get(DeliveryService).advanceDelivery(id);

    // 确认已送达且未拆阅
    const detail = await harness.agent().get(`/api/v1/letters/${id}`).set(h(USERS.ALICE));
    expect(detail.body.status).toBe('DELIVERED');
    expect(detail.body.openedAt).toBeNull();
    // 注意：此刻窗口可能仍在（8s），但「送达即关窗」应优先于窗口判定
    const recall = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    expect(recall.status).toBe(409);
    expect(recall.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(recall.body.error.details.reason).toBe('DELIVERED');
    expect(recall.body.error.message).toContain('已送达');
  });

  it('Q-REC-06 未封装直接 send：409 + details.reason=NOT_SEALED', async () => {
    const draft = await createDraft();
    const res = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/send`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: draft.version });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(res.body.error.details.reason).toBe('NOT_SEALED');

    const after = await harness.agent().get(`/api/v1/letters/${draft.id}`).set(h(USERS.ALICE));
    expect(after.body.status).toBe('DRAFT');
  });

  it('Q-REC-07 非寄件人 send / recall → 403 FORBIDDEN', async () => {
    const { id } = await sealAndSend();

    // 收件人 bob 尝试 recall（不是寄件人）
    const recallByBob = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.BOB)).send({});
    expect(recallByBob.status).toBe(403);
    expect(recallByBob.body.error.code).toBe('FORBIDDEN');

    // 无关第三人 carol 尝试 recall
    const recallByCarol = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.CAROL)).send({});
    expect(recallByCarol.status).toBe(403);

    // 非寄件人 send（bob 尝试寄 alice 的信）
    const draft = await createDraft();
    const seal = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/seal`)
      .set(h(USERS.ALICE))
      .send({ expectedVersion: draft.version });
    const sendByBob = await harness
      .agent()
      .post(`/api/v1/letters/${draft.id}/send`)
      .set(h(USERS.BOB))
      .send({ expectedVersion: seal.body.letter.version });
    expect(sendByBob.status).toBe(403);
    expect(sendByBob.body.error.code).toBe('FORBIDDEN');
  });

  it('Q-REC-08 撤回后 job=CANCELLED，再推进投递仍为 RECALLED（不产生半撤回）', async () => {
    const { id } = await sealAndSend();
    const res = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    expect(res.status).toBe(200);
    expect(await jobStatus(id)).toBe('CANCELLED');

    // 模拟 poller/补偿再次 pick 到这封信：advanceDelivery 应 noop/cancelled，绝不改状态
    const advance = await app.get(DeliveryService).advanceDelivery(id);
    expect(['noop', 'cancelled']).toContain(advance.action);

    const detail = await harness.agent().get(`/api/v1/letters/${id}`).set(h(USERS.ALICE));
    expect(detail.body.status).toBe('RECALLED');
    expect(detail.body.deliveredAt).toBeNull();
    expect(await countEvents(id, 'delivery.delivered')).toBe(0);
  });
});
