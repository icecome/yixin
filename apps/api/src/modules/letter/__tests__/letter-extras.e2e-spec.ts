/**
 * 落款 / showEmail / 回信 / 图片附件的集成测试。
 *
 * 覆盖本轮新增的四项能力：
 * 1. 落款独立字段：注册默认取昵称，显式传入优先；
 * 2. showEmail=false 时对外展示回落昵称而非邮箱；
 * 3. 回信写 replyToId / rootLetterId，且对外只暴露原信编号；
 * 4. 图片附件先上传后绑定，读信时按 seq 返回。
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

/** 1x1 透明 PNG，用于附件上传。 */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function uploadPng(): Promise<{ id: string; url: string }> {
  const buffer = Buffer.from(PNG_BASE64, 'base64');
  const res = await harness
    .agent()
    .post('/api/v1/public/attachments')
    .attach('file', buffer, { filename: 'dot.png', contentType: 'image/png' });
  expect(res.status).toBe(201);
  return res.body as { id: string; url: string };
}

describe('落款与邮箱展示', () => {
  it('注册用户不传落款时默认取昵称', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({
        toEmail: 'bob@chisu.test',
        contentText: '正文',
        contentHtml: '<p>正文</p>',
      });
    expect(res.status).toBe(201);
    const letterNo = res.body.letterNo as string;

    const detail = await harness.agent().get(`/api/v1/public/letters/${letterNo}`);
    expect(detail.status).toBe(200);
    expect(detail.body.signature).toBe('阿黎');
  });

  it('显式落款优先于昵称', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({
        toEmail: 'bob@chisu.test',
        contentText: '正文',
        contentHtml: '<p>正文</p>',
        signature: '老友阿黎',
      });
    const detail = await harness.agent().get(`/api/v1/public/letters/${res.body.letterNo}`);
    expect(detail.body.signature).toBe('老友阿黎');
  });

  it('showEmail=false 时对外展示昵称而不是邮箱', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({
        toEmail: 'bob@chisu.test',
        contentText: '正文',
        contentHtml: '<p>正文</p>',
        showEmail: false,
      });
    const detail = await harness.agent().get(`/api/v1/public/letters/${res.body.letterNo}`);
    expect(detail.body.fromEmail).toBe('阿黎');
  });

  it('showEmail 默认 true 时展示账号邮箱', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .set(h(USERS.ALICE))
      .send({
        toEmail: 'bob@chisu.test',
        contentText: '正文',
        contentHtml: '<p>正文</p>',
      });
    const detail = await harness.agent().get(`/api/v1/public/letters/${res.body.letterNo}`);
    expect(detail.body.fromEmail).toContain('@');
  });
});

describe('回信链路', () => {
  it('回信写 replyToId 并对外暴露原信编号', async () => {
    const first = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'bob@chisu.test',
        contactEmail: 'guest@example.net',
        contentText: '第一封',
        contentHtml: '<p>第一封</p>',
      });
    const firstNo = first.body.letterNo as string;

    const reply = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'guest@example.net',
        contactEmail: 'bob@chisu.test',
        contentText: '回信正文',
        contentHtml: '<p>回信正文</p>',
        replyToLetterNo: firstNo,
      });
    expect(reply.status).toBe(201);

    const detail = await harness.agent().get(`/api/v1/public/letters/${reply.body.letterNo}`);
    expect(detail.body.replyToLetterNo).toBe(firstNo);
  });

  it('回信指向不存在的编号时报 404', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'bob@chisu.test',
        contentText: '正文',
        contentHtml: '<p>正文</p>',
        replyToLetterNo: 'YX-19990101-ZZZZ',
      });
    expect(res.status).toBe(404);
  });
});

describe('图片附件', () => {
  it('上传后可读取，且绑定到信后随详情返回', async () => {
    const uploaded = await uploadPng();
    expect(uploaded.id.length).toBeGreaterThan(0);

    // 读取：内容与 MIME 正确
    const read = await harness.agent().get(`/api/v1${uploaded.url}`);
    expect(read.status).toBe(200);
    expect(read.headers['content-type']).toBe('image/png');

    // 绑定到信
    const sent = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'bob@chisu.test',
        contactEmail: 'guest@example.net',
        contentText: '带图的信',
        contentHtml: '<p>带图的信</p>',
        attachmentIds: [uploaded.id],
      });
    expect(sent.status).toBe(201);

    const detail = await harness.agent().get(`/api/v1/public/letters/${sent.body.letterNo}`);
    expect(detail.body.attachments).toHaveLength(1);
    expect(detail.body.attachments[0].id).toBe(uploaded.id);
    expect(detail.body.attachments[0].mimeType).toBe('image/png');
  });

  it('非图片类型被拒绝', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/public/attachments')
      .attach('file', Buffer.from('hello'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
  });

  it('超过张数上限被拒绝', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      ids.push((await uploadPng()).id);
    }
    const res = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'bob@chisu.test',
        contactEmail: 'guest@example.net',
        contentText: '四张图',
        contentHtml: '<p>四张图</p>',
        attachmentIds: ids,
      });
    expect(res.status).toBe(400);
  });

  it('同一附件不能绑到两封信', async () => {
    const uploaded = await uploadPng();
    const first = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'bob@chisu.test',
        contactEmail: 'guest@example.net',
        contentText: '第一封',
        contentHtml: '<p>第一封</p>',
        attachmentIds: [uploaded.id],
      });
    expect(first.status).toBe(201);

    const second = await harness
      .agent()
      .post('/api/v1/public/letters')
      .send({
        toEmail: 'bob@chisu.test',
        contactEmail: 'guest@example.net',
        contentText: '第二封',
        contentHtml: '<p>第二封</p>',
        attachmentIds: [uploaded.id],
      });
    expect(second.status).toBe(400);
  });
});
