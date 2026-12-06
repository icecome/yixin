/**
 * 投递双轨测试：advanceDelivery 幂等 + 停掉 poller 后补偿扫描仍能送达。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { DeliveryService } from '../delivery.service';
import { DeliveryCompensatorService } from '../delivery-compensator.service';
import { DeliveryPollerService } from '../delivery-poller.service';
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

/** 建草稿 → 封装 → 寄出，返回 letterId 与 etaAt。 */
async function sendLetter(): Promise<{ id: string }> {
  const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({
    recipientId: USERS.BOB,
    subject: '投递测试',
    contentMd: '投递测试正文',
  });
  const id: string = draft.body.id;
  const seal = await harness
    .agent()
    .post(`/api/v1/letters/${id}/seal`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: draft.body.version });
  const send = await harness
    .agent()
    .post(`/api/v1/letters/${id}/send`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: seal.body.letter.version });
  expect(send.status).toBe(200);
  return { id };
}

describe('Delivery · advanceDelivery 幂等', () => {
  it('同一 job 连续推进多次：状态终态一致，delivery 事件各 1 条', async () => {
    const { id } = await sendLetter();
    const delivery = app.get(DeliveryService);
    const r1 = await delivery.advanceDelivery(id);
    // 未到期 → deferred
    expect(['deferred', 'in_transit']).toContain(r1.action);

    // 把 eta 提前到过去，模拟到期
    await delivery.forceDue(id, new Date());

    const results = await Promise.all([
      delivery.advanceDelivery(id),
      delivery.advanceDelivery(id),
      delivery.advanceDelivery(id),
    ]);
    expect(results.some((r) => r.action === 'delivered' || r.action === 'noop')).toBe(true);

    const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('DELIVERED');
    const delivered = await prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'delivery.delivered' } });
    const transit = await prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'delivery.transit' } });
    expect(delivered).toBe(1);
    expect(transit).toBe(1);
  });

  it('无 job 的 letter → noop(no_job)', async () => {
    const draft = await harness
      .agent()
      .post('/api/v1/letters')
      .set(h(USERS.ALICE))
      .send({ recipientId: USERS.BOB, contentMd: 'x' });
    const r = await app.get(DeliveryService).advanceDelivery(draft.body.id);
    expect(r.action).toBe('noop');
    expect(r.reason).toBe('no_job');
  });

  it('已撤回（job CANCELLED）→ noop，永不投递', async () => {
    const { id } = await sendLetter();
    await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    const r = await app.get(DeliveryService).advanceDelivery(id);
    expect(['noop', 'cancelled']).toContain(r.action);
    const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('RECALLED');
  });
});

describe('Delivery · 停 poller 后补偿扫描兜底（TC-DELIV-02）', () => {
  it('停止 poller，到期后仅靠 compensateOnce() 送达，delivery.delivered 仍恰好 1 条', async () => {
    const { id } = await sendLetter();
    const poller = app.get(DeliveryPollerService);
    const compensator = app.get(DeliveryCompensatorService);

    poller.stop();
    expect(poller.isRunning()).toBe(false);

    // 把 eta 提前到过去（模拟 30s 到期）
    await app.get(DeliveryService).forceDue(id, new Date());

    // poller 已停，tick() 应为空操作
    const tickCount = await poller.tick();
    expect(tickCount).toBe(0);
    let row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('SENT');

    // 补偿扫描送达
    const summary = await compensator.compensateOnce();
    expect(summary.delivered).toBeGreaterThanOrEqual(1);
    row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('DELIVERED');

    // 再扫一次，不重复写事件
    await compensator.compensateOnce();
    const delivered = await prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'delivery.delivered' } });
    expect(delivered).toBe(1);

    poller.start();
    expect(poller.isRunning()).toBe(true);
  }, 30_000);

  it('补偿扫描不会把已撤回的信投递出去', async () => {
    const { id } = await sendLetter();
    await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    const compensator = app.get(DeliveryCompensatorService);
    await app.get(DeliveryService).forceDue(id, new Date());
    await compensator.compensateOnce();
    const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('RECALLED');
    const delivered = await prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'delivery.delivered' } });
    expect(delivered).toBe(0);
  });

  it('撤回 vs 投递竞态压测：无「已撤回但已送达」组合', async () => {
    const delivery = app.get(DeliveryService);
    for (let i = 0; i < 5; i += 1) {
      const { id } = await sendLetter();
      await delivery.forceDue(id, new Date());
      const [recallRes] = await Promise.all([
        harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({}),
        delivery.advanceDelivery(id),
      ]);
      const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
      const job = await prismaOf(app).deliveryJob.findUniqueOrThrow({ where: { letterId: id } });
      if (recallRes.status === 200) {
        // 撤回成功：必须 RECALLED + job CANCELLED
        expect(row.status).toBe('RECALLED');
        expect(job.status).toBe('CANCELLED');
        expect(row.deliveredAt).toBeNull();
      } else {
        // 撤回失败（已被投递抢占）：必须已送达且 job DONE
        expect(recallRes.status).toBe(409);
        expect(row.status).toBe('DELIVERED');
        expect(job.status).toBe('DONE');
      }
    }
    await sleep(10);
  }, 40_000);
});
