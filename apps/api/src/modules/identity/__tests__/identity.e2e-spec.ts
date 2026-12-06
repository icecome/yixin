/**
 * F-02 身份配置 e2e。
 *
 * 覆盖验收标准（规划 3.4 F-02）：
 * - `GET /me` 返回完整资料与 `profileCompleted`
 * - `PATCH /me` 必填校验（昵称空 / 兴趣为空 / 超量 / 超长）
 * - **拒真实照片**：`avatarKey` 传 URL / data:image / *.jpg → 400 AVATAR_NOT_ALLOWED
 * - `avatarKey` 非预设 key → 400 AVATAR_NOT_ALLOWED
 * - IANA 时区校验：非法（+08:00 / Mars/Base）→ 400 TIMEZONE_INVALID
 * - 兴趣标签去重 + 上限 5 个
 * - 完成后 `profileCompleted=true`
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LoginResponse, UserProfile } from '@chisu/shared-types';

import { SEED_ACCOUNTS, createTestApp, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;

beforeAll(async () => {
  harness = await createTestApp({ AUTH_RATE_LIMIT_MAX: '0' });
});

afterAll(async () => {
  await harness.close();
});

/** 注册一个新账号并返回其 access token。 */
async function registerFresh(email: string): Promise<{ token: string; user: UserProfile }> {
  const res = await harness
    .agent()
    .post('/api/v1/auth/register')
    .send({ email, password: 'chisu1234', acceptedTerms: true });
  expect(res.status).toBe(201);
  const body = res.body as { user: UserProfile; tokens: { accessToken: string } };
  return { token: body.tokens.accessToken, user: body.user };
}

describe('F-02 · GET /me', () => {
  it('返回种子账号完整资料，profileCompleted=true', async () => {
    const login = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: SEED_ACCOUNTS.ALICE.email, password: SEED_ACCOUNTS.ALICE.password });
    const token = (login.body as LoginResponse).tokens.accessToken;

    const res = await harness.agent().get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const user = res.body.user as UserProfile;
    expect(user.handle).toBe('alice');
    expect(user.avatarKey).toBe('fern');
    expect(user.interests.length).toBeGreaterThan(0);
    expect(user.timezone).toBe('Asia/Shanghai');
    expect(user.profileCompleted).toBe(true);
    // 绝不泄漏密码哈希
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain('$2b$');
  });

  it('新注册账号 profileCompleted=false', async () => {
    const { token } = await registerFresh('f02-me-new@chisu.test');
    const res = await harness.agent().get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user.profileCompleted).toBe(false);
    expect(res.body.user.avatarKey).toBeNull();
    expect(res.body.user.interests).toEqual([]);
  });
});

describe('F-02 · PATCH /me 正常流', () => {
  it('填写昵称/插画头像/兴趣/时区 → 保存成功且 profileCompleted=true', async () => {
    const { token } = await registerFresh('f02-update-ok@chisu.test');

    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        displayName: '夜里写信的人',
        avatarKey: 'whale',
        interests: ['阅读', '写信', '雨天'],
        writingStyle: '喜欢在深夜写长信。',
        timezone: 'Asia/Tokyo',
        city: '京都',
        country: 'jp',
      });

    expect(res.status).toBe(200);
    const user = res.body.user as UserProfile;
    expect(user.displayName).toBe('夜里写信的人');
    expect(user.avatarKey).toBe('whale');
    expect(user.interests).toEqual(['阅读', '写信', '雨天']);
    expect(user.timezone).toBe('Asia/Tokyo');
    expect(user.city).toBe('京都');
    expect(user.country).toBe('JP'); // 归一为大写
    expect(user.profileCompleted).toBe(true);
  });

  it('兴趣标签自动去重', async () => {
    const { token } = await registerFresh('f02-dedupe@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ displayName: '阿去', avatarKey: 'moon', interests: ['阅读', '阅读', '旅行'], timezone: 'UTC' });

    expect(res.status).toBe(200);
    expect(res.body.user.interests).toEqual(['阅读', '旅行']);
  });

  it('空 body → 幂等返回当前资料（不报错）', async () => {
    const { token } = await registerFresh('f02-empty@chisu.test');
    const res = await harness.agent().patch('/api/v1/me').set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('f02-empty@chisu.test');
  });
});

describe('F-02 · 拒真实照片（AVATAR_NOT_ALLOWED）', () => {
  const cases: Array<{ label: string; avatarKey: string }> = [
    { label: 'https 外链', avatarKey: 'https://example.com/me.jpg' },
    { label: 'data:image', avatarKey: 'data:image/png;base64,iVBORw0KGgo=' },
    { label: 'jpg 文件名', avatarKey: 'photo.jpg' },
    { label: 'blob URL', avatarKey: 'blob:http://localhost/abc' },
  ];

  for (const item of cases) {
    it(`${item.label} → 400 AVATAR_NOT_ALLOWED`, async () => {
      const { token } = await registerFresh(`f02-photo-${Buffer.from(item.label).toString('hex').slice(0, 8)}@chisu.test`);
      const res = await harness
        .agent()
        .patch('/api/v1/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ avatarKey: item.avatarKey });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('AVATAR_NOT_ALLOWED');
      expect(res.body.error.message).toContain('插画');
    });
  }

  it('未知预设 key → 400 AVATAR_NOT_ALLOWED', async () => {
    const { token } = await registerFresh('f02-avatar-unknown@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarKey: 'not-a-preset' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('AVATAR_NOT_ALLOWED');
    expect(res.body.error.details.reason).toBe('UNKNOWN_PRESET');
  });
});

describe('F-02 · 必填与边界校验', () => {
  it('昵称为空白 → 400 VALIDATION_ERROR', async () => {
    const { token } = await registerFresh('f02-name-empty@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ displayName: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('昵称含换行 → 400 VALIDATION_ERROR', async () => {
    const { token } = await registerFresh('f02-name-newline@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ displayName: '第一行\n第二行' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('兴趣为空数组 → 400 INTERESTS_INVALID', async () => {
    const { token } = await registerFresh('f02-interests-empty@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ interests: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INTERESTS_INVALID');
  });

  it('兴趣超过 5 个 → 400 INTERESTS_INVALID', async () => {
    const { token } = await registerFresh('f02-interests-many@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ interests: ['阅读', '写信', '旅行', '电影', '音乐', '摄影'] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INTERESTS_INVALID');
  });

  it('单个兴趣超长 → 400 INTERESTS_INVALID', async () => {
    const { token } = await registerFresh('f02-interests-long@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ interests: ['这是一个明显超过十二个字的兴趣标签内容'] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INTERESTS_INVALID');
  });

  it('非法 IANA 时区（+08:00）→ 400 TIMEZONE_INVALID', async () => {
    const { token } = await registerFresh('f02-tz-offset@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ timezone: '+08:00' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TIMEZONE_INVALID');
  });

  it('非法 IANA 时区（Mars/Base）→ 400 TIMEZONE_INVALID', async () => {
    const { token } = await registerFresh('f02-tz-mars@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ timezone: 'Mars/Base' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TIMEZONE_INVALID');
  });

  it('合法但非预设列表的 IANA 时区可用（Europe/Lisbon）', async () => {
    const { token } = await registerFresh('f02-tz-lisbon@chisu.test');
    const res = await harness
      .agent()
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ timezone: 'Europe/Lisbon' });
    expect(res.status).toBe(200);
    expect(res.body.user.timezone).toBe('Europe/Lisbon');
  });

  it('未认证访问 /me → 401', async () => {
    const res = await harness.agent().get('/api/v1/me');
    expect(res.status).toBe(401);
  });
});
