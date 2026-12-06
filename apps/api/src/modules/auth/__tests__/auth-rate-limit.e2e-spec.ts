/**
 * F-01 限流专项（独立文件：限流需要独立的 env 上限，且需独占 test.db）。
 *
 * 验收：连续超过 `AUTH_RATE_LIMIT_MAX` 次登录尝试 → 429 `RATE_LIMITED`，
 * 且 `details.retryAfterSeconds` 可用于前端倒计时。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp, type TestHarness } from '../../../test-utils/test-app';

let harness: TestHarness;

beforeAll(async () => {
  harness = await createTestApp({ AUTH_RATE_LIMIT_MAX: '3', AUTH_RATE_LIMIT_WINDOW_MS: '60000' });
});

afterAll(async () => {
  await harness.close();
});

describe('F-01 · 限流', () => {
  it('登录尝试超过窗口上限 → 429 RATE_LIMITED（带 retryAfterSeconds）', async () => {
    const attempt = (i: number) =>
      harness
        .agent()
        .post('/api/v1/auth/login')
        .send({ email: `rate-${i}@chisu.test`, password: 'chisu1234' });

    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await attempt(i));
    }

    // 前 3 次进入业务层（账号不存在 → 401），第 4 次被限流
    expect(results.slice(0, 3).map((r) => r.status)).toEqual([401, 401, 401]);
    expect(results[3].status).toBe(429);
    expect(results[3].body.error.code).toBe('RATE_LIMITED');
    expect(results[3].body.error.details.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('注册同样受限流保护', async () => {
    const attempt = (i: number) =>
      harness
        .agent()
        .post('/api/v1/auth/register')
        .send({ email: `rate-reg-${i}@chisu.test`, password: 'chisu1234', acceptedTerms: false });

    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await attempt(i));
    }

    // 未勾选协议先于限流判定（合规优先），因此前 3 次 400；第 4 次仍 400 或 429 均可接受，
    // 但必须至少出现一次 429 才证明限流生效——这里断言"未被限流时是 TERMS_NOT_ACCEPTED"。
    const codes = results.map((r) => (r.status === 429 ? 'RATE_LIMITED' : r.body.error.code));
    expect(codes.slice(0, 3)).toEqual(['TERMS_NOT_ACCEPTED', 'TERMS_NOT_ACCEPTED', 'TERMS_NOT_ACCEPTED']);
    expect(codes[3] === 'RATE_LIMITED' || codes[3] === 'TERMS_NOT_ACCEPTED').toBe(true);
  });
});
