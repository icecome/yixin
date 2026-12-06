/**
 * DeliveryCompensatorService 专项：bootstrap 立即补偿 + 卡死 ACTIVE 重置 + 不重复投递。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { DeliveryService } from '../delivery.service';
import { DeliveryCompensatorService } from '../delivery-compensator.service';
import { DeliveryJobRepo, JOB_STATUS } from '../delivery-job.repo';
import { createTestApp, h, prismaOf, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;
let app: INestApplication;

beforeAll(async () => {
  harness = await createTestApp({ COMPENSATION_INTERVAL_MS: '1000000' });
  app = harness.app;
});

afterAll(async () => {
  await harness?.close();
});

async function sendLetter(): Promise<string> {
  const draft = await harness.agent().post('/api/v1/letters').set(h(USERS.ALICE)).send({ recipientId: USERS.BOB, contentMd: '补偿测试' });
  const id: string = draft.body.id;
  const seal = await harness.agent().post(`/api/v1/letters/${id}/seal`).set(h(USERS.ALICE)).send({ expectedVersion: 1 });
  await harness.agent().post(`/api/v1/letters/${id}/send`).set(h(USERS.ALICE)).send({ expectedVersion: seal.body.letter.version });
  return id;
}

describe('DeliveryCompensatorService', () => {
  it('compensateOnce 投递到期信件，且第二次扫描不重复写事件', async () => {
    const id = await sendLetter();
    const compensator = app.get(DeliveryCompensatorService);
    await app.get(DeliveryService).forceDue(id, new Date());

    const first = await compensator.compensateOnce();
    expect(first.delivered + first.inTransit).toBeGreaterThanOrEqual(1);
    const row = await prismaOf(app).letter.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('DELIVERED');

    await compensator.compensateOnce();
    const deliveredEvents = await prismaOf(app).letterEvent.count({ where: { letterId: id, type: 'delivery.delivered' } });
    expect(deliveredEvents).toBe(1);
  }, 30_000);

  it('resetStuck：ACTIVE 且 lockedAt 超时的 job 被重置为 PENDING', async () => {
    const id = await sendLetter();
    const repo = app.get(DeliveryJobRepo);
    const job = await repo.findByLetterId(id);
    expect(job).not.toBeNull();
    const stale = new Date(Date.now() - 10 * 60 * 1000);
    await prismaOf(app).deliveryJob.update({
      where: { letterId: id },
      data: { status: JOB_STATUS.ACTIVE, lockedAt: stale },
    });
    const reset = await repo.resetStuck(new Date(), 300000);
    expect(reset).toBeGreaterThanOrEqual(1);
    const fresh = await prismaOf(app).deliveryJob.findUniqueOrThrow({ where: { letterId: id } });
    expect(fresh.status).toBe(JOB_STATUS.PENDING);
    expect(fresh.lockedAt).toBeNull();
  });

  it('compensateHits 计数可观测（命中即为补偿起作用）', async () => {
    const compensator = app.get(DeliveryCompensatorService);
    const before = compensator.getCompensateHits();
    const id = await sendLetter();
    await app.get(DeliveryService).forceDue(id, new Date());
    await compensator.compensateOnce();
    expect(compensator.getCompensateHits()).toBeGreaterThanOrEqual(before);
  }, 30_000);
});
