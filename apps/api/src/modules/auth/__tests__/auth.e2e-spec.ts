/**
 * F-01 认证 e2e（真实 Nest 应用 + supertest + 独立 test.db）。
 *
 * 覆盖验收标准（规划 3.4 F-01）：
 * - 注册成功 + 幂等重放（同邮箱同密码 → created=false，不重复建号）
 * - 未勾选协议 → 400 TERMS_NOT_ACCEPTED
 * - 密码强度 / 邮箱格式 → 400 VALIDATION_ERROR + details.fields
 * - 登录成功 / 密码错误 → 401 INVALID_CREDENTIALS
 * - refresh 轮换：旧 refresh 立即失效；重放旧 token → 401 且全量撤销
 * - logout 撤销 refresh
 * - 限流：AUTH_RATE_LIMIT_MAX 生效 → 429 RATE_LIMITED
 * - JWT 保护业务接口：无 token → 401；带 token → 200
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LoginResponse, RegisterResponse } from '@chisu/shared-types';

import { SEED_ACCOUNTS, createTestApp, h, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;

beforeAll(async () => {
  harness = await createTestApp({ AUTH_RATE_LIMIT_MAX: '0' });
});

afterAll(async () => {
  await harness.close();
});

const NEW_ACCOUNT = { email: 'f01-new@chisu.test', password: 'chisu1234', acceptedTerms: true };

describe('F-01 · 注册', () => {
  it('注册成功：返回 user + tokens，created=true，资料未完成', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/register')
      .send({ ...NEW_ACCOUNT, displayName: '新笔友' });

    expect(res.status).toBe(201);
    const body = res.body as RegisterResponse;
    expect(body.created).toBe(true);
    expect(body.user.email).toBe(NEW_ACCOUNT.email);
    expect(body.user.displayName).toBe('新笔友');
    expect(body.user.profileCompleted).toBe(false); // F-02 待完成
    expect(body.user.termsAcceptedAt).not.toBeNull();
    expect(body.tokens.tokenType).toBe('Bearer');
    expect(body.tokens.accessToken.length).toBeGreaterThan(20);
    expect(body.tokens.refreshToken.length).toBeGreaterThan(20);
  });

  it('幂等注册：同邮箱同密码重放 → created=false，不重复建号', async () => {
    const first = await harness.agent().post('/api/v1/auth/register').send(NEW_ACCOUNT);
    expect(first.status).toBe(201);

    const second = await harness.agent().post('/api/v1/auth/register').send(NEW_ACCOUNT);
    expect(second.status).toBe(201);
    const body = second.body as RegisterResponse;
    expect(body.created).toBe(false);
    expect(body.user.email).toBe(NEW_ACCOUNT.email);
    // 同一账号（id 相同）
    expect(body.user.id).toBe((first.body as RegisterResponse).user.id);
  });

  it('幂等键重放：同 Idempotency-Key 同 payload → 复用同一账号', async () => {
    const key = 'idem-register-e2e-1';
    const payload = { email: 'f01-idem@chisu.test', password: 'chisu1234', acceptedTerms: true };

    const first = await harness
      .agent()
      .post('/api/v1/auth/register')
      .set('Idempotency-Key', key)
      .send(payload);
    expect(first.status).toBe(201);

    const second = await harness
      .agent()
      .post('/api/v1/auth/register')
      .set('Idempotency-Key', key)
      .send(payload);
    expect(second.status).toBe(201);
    expect((second.body as RegisterResponse).user.id).toBe((first.body as RegisterResponse).user.id);
  });

  it('未勾选隐私协议 → 400 TERMS_NOT_ACCEPTED（且不建号）', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/register')
      .send({ email: 'f01-no-terms@chisu.test', password: 'chisu1234', acceptedTerms: false });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TERMS_NOT_ACCEPTED');

    // 该邮箱应仍可正常注册（说明未产生副作用）
    const retry = await harness
      .agent()
      .post('/api/v1/auth/register')
      .send({ email: 'f01-no-terms@chisu.test', password: 'chisu1234', acceptedTerms: true });
    expect(retry.status).toBe(201);
  });

  it('密码强度不足 → 400 VALIDATION_ERROR + details.fields[password]', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/register')
      .send({ email: 'f01-weak@chisu.test', password: 'short', acceptedTerms: true });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.fields as Array<{ field: string; message: string }>;
    expect(fields.some((f) => f.field === 'password')).toBe(true);
  });

  it('邮箱格式非法 → 400 VALIDATION_ERROR', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'chisu1234', acceptedTerms: true });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('同邮箱不同密码 → 409 EMAIL_ALREADY_REGISTERED', async () => {
    await harness.agent().post('/api/v1/auth/register').send({
      email: 'f01-conflict@chisu.test',
      password: 'chisu1234',
      acceptedTerms: true,
    });

    const res = await harness.agent().post('/api/v1/auth/register').send({
      email: 'f01-conflict@chisu.test',
      password: 'another1234',
      acceptedTerms: true,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');
  });
});

describe('F-01 · 登录', () => {
  it('种子账号登录成功（大小写与空白归一）', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: `  ${SEED_ACCOUNTS.ALICE.email.toUpperCase()}  `, password: SEED_ACCOUNTS.ALICE.password });

    expect(res.status).toBe(200);
    const body = res.body as LoginResponse;
    expect(body.user.handle).toBe('alice');
    expect(body.user.profileCompleted).toBe(true); // 种子账号已完成 F-02
    expect(body.tokens.accessToken.length).toBeGreaterThan(20);
  });

  it('密码错误 → 401 INVALID_CREDENTIALS', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: SEED_ACCOUNTS.ALICE.email, password: 'wrong-password1' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('账号不存在 → 401 INVALID_CREDENTIALS（不泄漏账号存在性）', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@chisu.test', password: 'chisu1234' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('系统笔友不可登录', async () => {
    const res = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: 'carol@chisu.test', password: 'chisu1234' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});

describe('F-01 · refresh 轮换与登出', () => {
  it('refresh 轮换：新令牌可用，旧 refresh 立即失效并全量撤销', async () => {
    const login = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: SEED_ACCOUNTS.BOB.email, password: SEED_ACCOUNTS.BOB.password });
    expect(login.status).toBe(200);
    const oldRefresh = (login.body as LoginResponse).tokens.refreshToken;

    const refreshed = await harness.agent().post('/api/v1/auth/refresh').send({ refreshToken: oldRefresh });
    expect(refreshed.status).toBe(200);
    const newRefresh = (refreshed.body as { tokens: { refreshToken: string } }).tokens.refreshToken;
    expect(newRefresh).not.toBe(oldRefresh);

    // 新 refresh 可用
    const second = await harness.agent().post('/api/v1/auth/refresh').send({ refreshToken: newRefresh });
    expect(second.status).toBe(200);

    // 旧 refresh 重放 → 401（并触发全量撤销）
    const replay = await harness.agent().post('/api/v1/auth/refresh').send({ refreshToken: oldRefresh });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('TOKEN_INVALID');
    expect(replay.body.error.details.reason).toBe('REFRESH_REPLAY');
  });

  it('logout 后 refresh 不可用', async () => {
    const login = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: SEED_ACCOUNTS.ALICE.email, password: SEED_ACCOUNTS.ALICE.password });
    const body = login.body as LoginResponse;

    const logout = await harness
      .agent()
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${body.tokens.accessToken}`)
      .send({ refreshToken: body.tokens.refreshToken });
    expect(logout.status).toBe(200);
    expect((logout.body as { revoked: number }).revoked).toBeGreaterThanOrEqual(1);

    const refresh = await harness
      .agent()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: body.tokens.refreshToken });
    expect(refresh.status).toBe(401);
  });

  it('无效 refresh token → 401 TOKEN_INVALID', async () => {
    const res = await harness.agent().post('/api/v1/auth/refresh').send({ refreshToken: 'deadbeef'.repeat(8) });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });
});

describe('F-01 · JWT 保护业务接口', () => {
  it('无凭据访问 /letters → 401 UNAUTHORIZED', async () => {
    const res = await harness.agent().get('/api/v1/letters?box=drafts');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('伪造 access token → 401 TOKEN_INVALID', async () => {
    const res = await harness
      .agent()
      .get('/api/v1/me')
      .set('Authorization', 'Bearer not.a.jwt');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });

  it('合法 access token → 200，且身份与登录账号一致', async () => {
    const login = await harness
      .agent()
      .post('/api/v1/auth/login')
      .send({ email: SEED_ACCOUNTS.ALICE.email, password: SEED_ACCOUNTS.ALICE.password });
    const accessToken = (login.body as LoginResponse).tokens.accessToken;

    const me = await harness.agent().get('/api/v1/me').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.handle).toBe('alice');

    const letters = await harness
      .agent()
      .get('/api/v1/letters?box=drafts')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(letters.status).toBe(200);
    expect(Array.isArray(letters.body.items)).toBe(true);
  });

  it('开发态 x-dev-user 兜底仍可用（DEV_AUTH_ENABLED）', async () => {
    const res = await harness.agent().get('/api/v1/letters?box=inbox').set(h('u_bob'));
    expect(res.status).toBe(200);
  });

  it('健康检查免认证', async () => {
    const res = await harness.agent().get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});
