/**
 * QA 独立用例（严过关）· F-06 投递双轨（poller + 补偿扫描）与撤回后的不可投递性。
 *
 *   Q-CMP-01  停 poller 后，仅靠补偿扫描仍能送达；delivery.delivered 事件恰好 1 条；
 *             deliveredAt 只写一次（重复推进不改变首次时间）
 *   Q-CMP-02  撤回后 job = CANCELLED，等待 ≥2 个 poll 周期信件仍为 RECALLED（不再被投递）
 *
 * 本文件用**较短的定时器**（poller 100ms / 补偿 300ms）避免长时间等待，同时保留真实
 * 双轨语义；与工程师既有 delivery-compensator.spec 不同的地方在于：
 * -- 显式断言 deliveredAt 的「只写一次」；
 * -- 撤回后真实等待 ≥2 个 poll 周期观察投递无发生了。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { DeliveryPollerService } from '../delivery-poller.service';
import { DeliveryService } from '../delivery.service';
import { createTestApp, h, prismaOf, sleep, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;

const POLL_MS = 100;

beforeAll(async () => {
  harness = await createTestApp({
    // 让定时器真正跑起来（覆盖 test-app 默认的「套件不自动扫描」）
    DELIVERY_POLL_INTERVAL_MS: String(POLL_MS),
    COMPENSATION_INTERVAL_MS: '300',
  });
  app = harness.app;
});

afterAll(async () => {
  await harness?.close();
});

async function sealAndSend(): Promise<string> {
  const created = await harness
    .agent()
    .post('/api/v1/letters')
    .set(h(USERS.ALICE))
    .send({ recipientId: USERS.BOB, subject: 'QA 双轨', contentMd: '用于投递双轨验证的一封信。' });
  expect(created.status).toBe(201);
  const seal = await harness
    .agent()
    .post(`/api/v1/letters/${created.body.id}/seal`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: created.body.version });
  expect(seal.status).toBe(200);
  const send = await harness
    .agent()
    .post(`/api/v1/letters/${created.body.id}/send`)
    .set(h(USERS.ALICE))
    .send({ expectedVersion: seal.body.letter.version });
  expect(send.status).toBe(200);
  return created.body.id;
}

async function getStatus(id: string): Promise<string> {
  const row = await prismaOf(app).letter.findUnique({ where: { id } });
  return row!.status;
}

async function countDeliveredEvents(id: string): Promise<number> {
  return prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'delivery.delivered' } });
}

/** 轮询直到条件满足或超时。 */
async function waitUntil(fn: () => Promise<boolean>, timeoutMs: number, stepMs = 100): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return true;
    await sleep(stepMs);
  }
  return false;
}

describe('QA · F-06 投递双轨', () => {
  it('Q-CMP-01 停 poller 靠补偿扫描送达：delivery.delivered 恰好 1 条，deliveredAt 只写一次', async () => {
    // 停 poller（模拟 worker 挂掉）
    const stop = await harness.agent().post('/api/v1/dev/delivery/stop').send({});
    expect(stop.status).toBe(200);
    expect(app.get(DeliveryPollerService).isRunning()).toBe(false);

    // 寄出一封 ETA 被压缩到很短的信（DEV_ETA_SCALE=3600 → 30h => 30s；先把 eta 拉到过去）
    const id = await sealAndSend();
    // 用 forceDue 把 ETA 拉到过去，但**不**触发 advance（dev force-deliver 会触发，这里绕开它）
    await app.get(DeliveryService).forceDue(id, new Date());

    // poller 已停，只能靠补偿扫描（300ms 间隔）送达
    const delivered = await waitUntil(async () => (await getStatus(id)) === 'DELIVERED', 5000);
    expect(delivered).toBe(true);

    // 记录首次 deliveredAt，再等 2 个补偿周期确认未被重写
    const firstDeliveredAt = (await prismaOf(app).letter.findUnique({ where: { id } }))!.deliveredAt!.getTime();
    await sleep(700); // ≈2 个补偿周期
    const afterDeliveredAt = (await prismaOf(app).letter.findUnique({ where: { id } }))!.deliveredAt!.getTime();
    expect(afterDeliveredAt).toBe(firstDeliveredAt); // deliveredAt 只写一次
    expect(await countDeliveredEvents(id)).toBe(1); // 事件幂等，恰好 1 条

    // 恢复 poller，避免影响后续用例
    await harness.agent().post('/api/v1/dev/delivery/start').send({});
    expect(app.get(DeliveryPollerService).isRunning()).toBe(true);
  });

  it('Q-CMP-02 撤回后 job=CANCELLED，等待 ≥2 个 poll 周期仍为 RECALLED', async () => {
    const id = await sealAndSend();

    // 撤回（未送达、窗口内）
    const recall = await harness.agent().post(`/api/v1/letters/${id}/recall`).set(h(USERS.ALICE)).send({});
    expect(recall.status).toBe(200);
    expect(recall.body.letter.status).toBe('RECALLED');

    const job = await prismaOf(app).deliveryJob.findUnique({ where: { letterId: id } });
    expect(job?.status).toBe('CANCELLED');

    // 把 ETA 拉到过去：若双保险失效，poller 会在下一轮把它投递出去
    await app.get(DeliveryService).forceDue(id, new Date());

    // 等待 ≥2 个 poll 周期（这里给足 ~1s，约 10 个周期）
    await sleep(POLL_MS * 10 + 200);

    expect(await getStatus(id)).toBe('RECALLED');
    expect(await countDeliveredEvents(id)).toBe(0);

    const afterJob = await prismaOf(app).deliveryJob.findUnique({ where: { letterId: id } });
    expect(afterJob?.status).toBe('CANCELLED');
  });
});
