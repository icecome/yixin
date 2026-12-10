/**
 * 公共信件与邮箱往来接口的集成测试。
 *
 * 覆盖需求三条核心规则：
 * 1. 匿名可发信，成功后得到编号；
 * 2. 凭编号只能看这一封，且不泄露权限 / 事件 / 往来；
 * 3. 注册用户按自己邮箱看到多封往来，非参与者只能单封只读。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp, h, USERS, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;

beforeAll(async () => {
  harness = await createTestApp();
});

afterAll(async () => {
  await harness.close();
});

interface SendResult {
  letterNo: string;
  letterId: string;
  status: string;
  source: string;
}

async function sendAnonymousLetter(overrides: Record<string, unknown> = {}): Promise<SendResult> {
  const res = await harness
    .agent()
    .post('/api/v1/public/letters')
    .send({
      toEmail: 'bob@chisu.test',
      contactEmail: 'guest@example.net',
      title: '匿名来信',
      contentText: '这是匿名正文。',
      contentHtml: '<p>这是匿名正文。</p>',
      ...overrides,
    })
    .expect(201);
  return res.body as SendResult;
}

describe('公共发信 · 匿名与账号共用链路', () => {
  it('匿名发信成功：返回编号、SENT 状态与 ANONYMOUS 来源', async () => {
    const result = await sendAnonymousLetter();
    expect(result.letterNo).toMatch(/^YX-\d{8}-[A-Z0-9]{4}$/);
    expect(result.status).toBe('SENT');
    expect(result.source).toBe('ANONYMOUS');
  });

  it('账号发信（x-dev-user）来源为 ACCOUNT，并进入自己邮箱的 out 列表', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({ toEmail: 'bob@chisu.test', title: '账号来信', contentText: '账号正文。' })
      .expect(201);
    const created = res.body as SendResult;
    expect(created.source).toBe('ACCOUNT');

    const list = await harness.agent().get('/api/v1/me/letters?direction=out').set(h(USERS.ALICE)).expect(200);
    const numbers = (list.body.items as Array<{ letterNo: string }>).map((item) => item.letterNo);
    expect(numbers).toContain(created.letterNo);
  });

  it('账号给自己发信被拒绝（SELF_LETTER_FORBIDDEN）', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({ toEmail: 'alice@chisu.test', contentText: '给自己' })
      .expect(400);
    expect(res.body.error.code).toBe('SELF_LETTER_FORBIDDEN');
  });

  it('收件邮箱非法被拒绝（VALIDATION_ERROR）', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({ toEmail: 'not-an-email', contentText: '正文' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('正文为空被拒绝（CONTENT_EMPTY）', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({ toEmail: 'bob@chisu.test', contentText: '   ' })
      .expect(400);
    expect(res.body.error.code).toBe('CONTENT_EMPTY');
  });

  it('富文本入库前被白名单清洗：script / on* / javascript: 全部移除', async () => {
    const created = await sendAnonymousLetter({
      contentHtml:
        '<p onclick="alert(1)">正文<script>alert(2)</script></p><img src=x onerror=alert(3)><a href="javascript:alert(4)">坏链接</a><a href="https://ok.test">好链接</a>',
    });
    const view = await harness.agent().get(`/api/v1/public/letters/${created.letterNo}`).expect(200);
    const html = String(view.body.contentHtml);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('https://ok.test');
  });
});

describe('编号查信 · 公共单封只读', () => {
  it('命中返回单封视图，且不含 permissions / events / thread 字段', async () => {
    const created = await sendAnonymousLetter();
    const res = await harness.agent().get(`/api/v1/public/letters/${created.letterNo}`).expect(200);
    const body = res.body as Record<string, unknown>;

    expect(body.letterNo).toBe(created.letterNo);
    expect(body.contentText).toBe('这是匿名正文。');
    expect(body.scopeNotice).toContain('仅展示编号对应的一封信');
    expect(body.permissions).toBeUndefined();
    expect(body.events).toBeUndefined();
    expect(body.thread).toBeUndefined();
    expect(body.readReceipt).toBeUndefined();
  });

  it('编号大小写不敏感（小写输入命中同一封）', async () => {
    const created = await sendAnonymousLetter();
    const res = await harness
      .agent()
      .get(`/api/v1/public/letters/${created.letterNo.toLowerCase()}`)
      .expect(200);
    expect(res.body.letterNo).toBe(created.letterNo);
  });

  it('编号不存在返回 404，且不泄露任何其他信件', async () => {
    const res = await harness.agent().get('/api/v1/public/letters/YX-20260101-ZZZZ').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('邮箱往来 · 注册用户多封视图', () => {
  it('未登录访问 /me/letters 返回 401', async () => {
    await harness.agent().get('/api/v1/me/letters').expect(401);
  });

  it('收件方邮箱能同时看到收到与发出的信件', async () => {
    const created = await sendAnonymousLetter();
    const res = await harness.agent().get('/api/v1/me/letters').set(h(USERS.BOB)).expect(200);
    expect(res.body.email).toBe('bob@chisu.test');

    const items = res.body.items as Array<{ letterNo: string; direction: string }>;
    expect(items.some((item) => item.letterNo === created.letterNo && item.direction === 'in')).toBe(true);
  });

  it('方向筛选 out 只返回自己发出的信', async () => {
    await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({ toEmail: 'bob@chisu.test', title: '发出的信', contentText: '正文' })
      .expect(201);

    const res = await harness.agent().get('/api/v1/me/letters?direction=out').set(h(USERS.ALICE)).expect(200);
    const items = res.body.items as Array<{ direction: string }>;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.direction === 'out')).toBe(true);
  });

  it('关键字搜索命中编号', async () => {
    const created = await sendAnonymousLetter();
    const res = await harness
      .agent()
      .get(`/api/v1/me/letters?q=${encodeURIComponent(created.letterNo)}`)
      .set(h(USERS.BOB))
      .expect(200);
    const items = res.body.items as Array<{ letterNo: string }>;
    expect(items.some((item) => item.letterNo === created.letterNo)).toBe(true);
  });

  it('参与者可看往来串，非参与者返回 403', async () => {
    const created = await sendAnonymousLetter();

    const thread = await harness
      .agent()
      .get(`/api/v1/me/letters/${created.letterNo}/thread`)
      .set(h(USERS.BOB))
      .expect(200);
    expect(thread.body.otherEmail).toBe('guest@example.net');
    expect((thread.body.items as unknown[]).length).toBeGreaterThan(0);

    const forbidden = await harness
      .agent()
      .get(`/api/v1/me/letters/${created.letterNo}/thread`)
      .set(h(USERS.CAROL))
      .expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('非参与者看详情：isParticipant=false、permissions=null', async () => {
    const created = await sendAnonymousLetter();
    const res = await harness
      .agent()
      .get(`/api/v1/me/letters/${created.letterNo}`)
      .set(h(USERS.CAROL))
      .expect(200);
    expect(res.body.isParticipant).toBe(false);
    expect(res.body.canViewThread).toBe(false);
    expect(res.body.permissions).toBeNull();
  });

  it('参与者看详情：isParticipant=true 且返回状态机权限', async () => {
    const created = await sendAnonymousLetter();
    const res = await harness
      .agent()
      .get(`/api/v1/me/letters/${created.letterNo}`)
      .set(h(USERS.BOB))
      .expect(200);
    expect(res.body.isParticipant).toBe(true);
    expect(res.body.canViewThread).toBe(true);
    expect(res.body.permissions).not.toBeNull();
  });
});
