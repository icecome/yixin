/**
 * 迟素 Web · 第一轮（F-04~F-07）全链路 e2e。
 *
 * 运行：`pnpm e2e`（根目录）
 *
 * 本脚本自行完成：
 * 1. 用独立数据库（prisma/e2e.db）+ **压缩时钟 env** 重建并播种；
 * 2. spawn 一个 API 子进程（3301 端口）；
 * 3. 跑完整业务链路与 3 条反例；
 * 4. 校验 Web 构建产物存在且静态资源可访问（本地静态服务器自检）。
 */

import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

import {
  API_DIR,
  E2E_ENV,
  WEB_DIST,
  api,
  assert,
  assertEqual,
  assertFileExists,
  getFailures,
  resetDatabase,
  sleep,
  startApi,
  step,
  waitForHttp,
  waitUntil,
} from './helpers.mjs';

const ALICE = 'u_alice';
const BOB = 'u_bob';
const CAROL = 'u_carol';

/**
 * 主流程。
 */
async function main() {
  const startedAt = Date.now();
  console.log('══════ 迟素 Web · F-04~F-07 全链路 e2e ══════');
  console.log(`压缩时钟 env：DEV_ETA_SCALE=${E2E_ENV.DEV_ETA_SCALE} RECALL_WINDOW_MS=${E2E_ENV.RECALL_WINDOW_MS}`);

  step('重建 e2e 数据库并播种');
  await resetDatabase();
  assert(true, 'prisma db push --force-reset + seed 完成');

  step('启动 API 子进程（端口 3301）');
  const { child, logs } = startApi();
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });

  const cleanup = () => {
    if (!exited) {
      child.kill('SIGTERM');
    }
  };

  try {
    await waitForHttp(`http://127.0.0.1:${E2E_ENV.PORT}/api/v1/health`, 60000);
    assert(true, 'API /health 可访问');

    const health = await api('GET', '/health');
    assertEqual(health.status, 200, 'GET /health 状态码');
    assertEqual(health.body.status, 'ok', 'health.status');

    // ───────────── 身份替身 ─────────────
    step('身份替身：GET /dev/users');
    const users = await api('GET', '/dev/users');
    assertEqual(users.status, 200, 'GET /dev/users 状态码');
    const ids = (users.body.items ?? []).map((item) => item.id);
    assert(ids.includes(ALICE) && ids.includes(BOB), `dev/users 含 alice 与 bob（实际 ${ids.join(',')}）`);

    const unauth = await api('GET', '/letters?box=drafts', { userId: null });
    assertEqual(unauth.status, 401, '缺少 x-dev-user 返回 401');
    assertEqual(unauth.body.error.code, 'UNAUTHORIZED', 'error.code');

    // ───────────── F-01 账号注册 / 登录 / 刷新 / 登出 ─────────────
    step('F-01 注册新账号（含协议勾选）');
    const NEW_EMAIL = `e2e-${Date.now()}@chisu.test`;
    const registered = await api('POST', '/auth/register', {
      body: { email: NEW_EMAIL, password: 'chisu1234', displayName: 'E2E 新笔友', acceptedTerms: true },
      headers: { 'Idempotency-Key': `e2e-register-${Date.now()}` },
    });
    assertEqual(registered.status, 201, 'POST /auth/register 状态码');
    assertEqual(registered.body.created, true, 'created=true（本次真正建号）');
    assertEqual(registered.body.user.email, NEW_EMAIL, '注册邮箱一致');
    assertEqual(registered.body.user.profileCompleted, false, '新账号身份未配置（F-02 待完成）');
    assert(registered.body.tokens.accessToken.length > 20, '签发 accessToken');
    assert(registered.body.tokens.refreshToken.length > 20, '签发 refreshToken');

    step('F-01 幂等注册：同邮箱同密码重放不重复建号');
    const replayed = await api('POST', '/auth/register', {
      body: { email: NEW_EMAIL, password: 'chisu1234', displayName: 'E2E 新笔友', acceptedTerms: true },
    });
    assertEqual(replayed.status, 201, '重放状态码');
    assertEqual(replayed.body.created, false, 'created=false（幂等命中）');
    assertEqual(replayed.body.user.id, registered.body.user.id, '同一账号 id');

    step('F-01 未勾选协议不可提交');
    const noTerms = await api('POST', '/auth/register', {
      body: { email: `e2e-noterms-${Date.now()}@chisu.test`, password: 'chisu1234', acceptedTerms: false },
    });
    assertEqual(noTerms.status, 400, '未勾选协议状态码');
    assertEqual(noTerms.body.error.code, 'TERMS_NOT_ACCEPTED', '未勾选协议错误码');

    step('F-01 登录（种子账号）');
    const login = await api('POST', '/auth/login', {
      body: { email: 'alice@chisu.test', password: 'chisu1234' },
    });
    assertEqual(login.status, 200, 'POST /auth/login 状态码');
    assertEqual(login.body.user.handle, 'alice', '登录账号 handle');
    assertEqual(login.body.user.profileCompleted, true, '种子账号身份已配置');
    const accessToken = login.body.tokens.accessToken;
    const refreshToken = login.body.tokens.refreshToken;

    step('F-01 错误密码 → 401 INVALID_CREDENTIALS');
    const badLogin = await api('POST', '/auth/login', {
      body: { email: 'alice@chisu.test', password: 'wrong-password1' },
    });
    assertEqual(badLogin.status, 401, '错误密码状态码');
    assertEqual(badLogin.body.error.code, 'INVALID_CREDENTIALS', '错误密码错误码');

    step('F-01 JWT 保护业务接口 + refresh 轮换');
    const jwtLetters = await api('GET', '/letters?box=inbox', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assertEqual(jwtLetters.status, 200, '带 JWT 访问 /letters 状态码');
    const refreshed = await api('POST', '/auth/refresh', { body: { refreshToken } });
    assertEqual(refreshed.status, 200, 'POST /auth/refresh 状态码');
    const newRefresh = refreshed.body.tokens.refreshToken;
    assert(newRefresh !== refreshToken, 'refresh 已轮换（新 token 与旧不同）');
    const replayRefresh = await api('POST', '/auth/refresh', { body: { refreshToken } });
    assertEqual(replayRefresh.status, 401, '旧 refresh 重放被拒');
    assertEqual(replayRefresh.body.error.code, 'TOKEN_INVALID', '旧 refresh 重放错误码');

    step('F-01 登出后 refresh 失效');
    const logout = await api('POST', '/auth/logout', {
      headers: { Authorization: `Bearer ${refreshed.body.tokens.accessToken}` },
      body: { refreshToken: newRefresh },
    });
    assertEqual(logout.status, 200, 'POST /auth/logout 状态码');
    const afterLogout = await api('POST', '/auth/refresh', { body: { refreshToken: newRefresh } });
    assertEqual(afterLogout.status, 401, '登出后 refresh 不可用');

    // ───────────── F-02 身份配置 ─────────────
    step('F-02 新账号身份未完成 → GET /me 返回 profileCompleted=false');
    const meBefore = await api('GET', '/me', {
      headers: { Authorization: `Bearer ${registered.body.tokens.accessToken}` },
    });
    assertEqual(meBefore.status, 200, 'GET /me 状态码');
    assertEqual(meBefore.body.user.profileCompleted, false, '未配置时 profileCompleted=false');
    assertEqual(meBefore.body.user.avatarKey, null, '未配置时头像为空');

    step('F-02 拒真实照片：avatarKey 传 https 外链');
    const photo = await api('PATCH', '/me', {
      headers: { Authorization: `Bearer ${registered.body.tokens.accessToken}` },
      body: { avatarKey: 'https://example.com/avatar.jpg' },
    });
    assertEqual(photo.status, 400, '照片头像状态码');
    assertEqual(photo.body.error.code, 'AVATAR_NOT_ALLOWED', '照片头像错误码');

    step('F-02 非法 IANA 时区');
    const badTz = await api('PATCH', '/me', {
      headers: { Authorization: `Bearer ${registered.body.tokens.accessToken}` },
      body: { timezone: 'Mars/Base' },
    });
    assertEqual(badTz.status, 400, '非法时区状态码');
    assertEqual(badTz.body.error.code, 'TIMEZONE_INVALID', '非法时区错误码');

    step('F-02 完成身份配置（昵称/插画头像/兴趣/时区）');
    const profile = await api('PATCH', '/me', {
      headers: { Authorization: `Bearer ${registered.body.tokens.accessToken}` },
      body: {
        displayName: 'E2E 新笔友',
        avatarKey: 'whale',
        interests: ['阅读', '写信'],
        writingStyle: '在测试里也要慢慢写。',
        timezone: 'Asia/Shanghai',
        city: '杭州',
        country: 'CN',
      },
    });
    assertEqual(profile.status, 200, 'PATCH /me 状态码');
    assertEqual(profile.body.user.avatarKey, 'whale', '插画头像已保存');
    assertEqual(profile.body.user.interests, ['阅读', '写信'], '兴趣标签已保存');
    assertEqual(profile.body.user.profileCompleted, true, '配置完成后 profileCompleted=true');

    // ───────────── F-04 草稿 + 自动保存 ─────────────
    step('F-04 阿黎新建草稿');
    const created = await api('POST', '/letters', {
      userId: ALICE,
      body: { recipientId: BOB, subject: '关于迟到的春天', contentMd: '小博：\n\n好久不见。', envelopeType: 'LINEN' },
    });
    assertEqual(created.status, 201, 'POST /letters 状态码');
    const letterId = created.body.id;
    assert(typeof letterId === 'string' && letterId.length > 0, `草稿 id 已生成：${letterId}`);
    assertEqual(created.body.status, 'DRAFT', '草稿初始状态');
    assertEqual(created.body.version, 1, '草稿初始版本');

    step('F-04 自动保存（PATCH，乐观锁）');
    const saved = await api('PATCH', `/letters/${letterId}`, {
      userId: ALICE,
      body: {
        expectedVersion: created.body.version,
        subject: '关于迟到的春天',
        contentMd: '小博：\n\n好久不见。上海的春天来得晚了一些，我在窗下写了一封信。\n\n阿黎',
        envelopeType: 'KRAFT',
      },
    });
    assertEqual(saved.status, 200, 'PATCH 状态码');
    assertEqual(saved.body.version, 2, 'PATCH 后版本自增');

    step('F-04 刷新还原：重新 GET 详情，内容与服务端一致');
    const restored = await api('GET', `/letters/${letterId}`, { userId: ALICE });
    assertEqual(restored.status, 200, 'GET /letters/:id 状态码');
    assertEqual(restored.body.contentMd, saved.body.contentMd, '刷新后正文 100% 还原');
    assertEqual(restored.body.envelopeType, 'KRAFT', '刷新后信封类型还原');
    assertEqual(restored.body.version, 2, '刷新后版本号还原');

    step('F-04 并发 PATCH：一个 200，一个 409 VERSION_CONFLICT');
    const [concurrentA, concurrentB] = await Promise.all([
      api('PATCH', `/letters/${letterId}`, {
        userId: ALICE,
        body: { expectedVersion: 2, contentMd: '窗口 A 的修改' },
      }),
      api('PATCH', `/letters/${letterId}`, {
        userId: ALICE,
        body: { expectedVersion: 2, contentMd: '窗口 B 的修改' },
      }),
    ]);
    const statuses = [concurrentA.status, concurrentB.status].sort((left, right) => left - right);
    assertEqual(statuses, [200, 409], '并发 PATCH 状态码分布');
    const conflict = concurrentA.status === 409 ? concurrentA : concurrentB;
    assertEqual(conflict.body.error.code, 'VERSION_CONFLICT', '冲突错误码');
    assert(
      conflict.body.error.details !== undefined && conflict.body.error.details.latest !== undefined,
      '409 响应携带 details.latest（最新内容）',
    );
    const winner = concurrentA.status === 200 ? concurrentA : concurrentB;
    assertEqual(winner.body.version, 3, '成功的一侧版本自增到 3');

    // 把内容收敛回期望值，供后续流程使用
    const finalizedMd = '小博：\n\n好久不见。上海的春天来得晚了一些，我在窗下写了一封信。\n\n阿黎';
    const finalize = await api('PATCH', `/letters/${letterId}`, {
      userId: ALICE,
      body: { expectedVersion: 3, contentMd: finalizedMd, subject: '关于迟到的春天', envelopeType: 'KRAFT' },
    });
    assertEqual(finalize.status, 200, '收敛内容 PATCH 状态码');
    assertEqual(finalize.body.version, 4, '收敛后版本号');
    const versionAfterAutosave = finalize.body.version;

    // ───────────── F-05 封装 + ETA ─────────────
    step('F-05 封装（写 letter_versions 快照 + 产出 ETA 依据）');
    const sealed = await api('POST', `/letters/${letterId}/seal`, {
      userId: ALICE,
      body: { expectedVersion: versionAfterAutosave, envelopeType: 'KRAFT' },
    });
    assertEqual(sealed.status, 200, 'POST /seal 状态码');
    assertEqual(sealed.body.letter.status, 'SEALED', '封装后状态');
    const formulaText = sealed.body.eta.breakdown.formulaText;
    console.log(`     ETA formulaText = "${formulaText}"`);
    assertEqual(formulaText, '初识 24h + 跨省 6h = 30h', 'ETA 文案与后端实时计算一致');
    assertEqual(sealed.body.eta.breakdown.envelopeExcluded, true, 'ETA 明确标注信封不参与');
    assertEqual(sealed.body.eta.breakdown.baseHours, 24, '基础时长（初识 24h）');
    assertEqual(sealed.body.eta.breakdown.distanceHours, 6, '距离加成（跨省 6h）');
    assert(sealed.body.eta.etaAt.length > 0, `封装时已算出 etaAt：${sealed.body.eta.etaAt}`);
    assert(
      new Date(sealed.body.eta.etaAt).getTime() - Date.now() < 40 * 1000,
      '压缩时钟生效：etaAt 距今 < 40 秒（30h 被压缩为 30s）',
    );

    step('F-05 信封切换不改变 ETA（退回编辑→换信封→再封装）');
    const unsealed = await api('POST', `/letters/${letterId}/unseal`, {
      userId: ALICE,
      body: { expectedVersion: sealed.body.letter.version },
    });
    assertEqual(unsealed.status, 200, 'POST /unseal 状态码');
    assertEqual(unsealed.body.status, 'DRAFT', '退回编辑后状态');
    await api('PATCH', `/letters/${letterId}`, {
      userId: ALICE,
      body: { expectedVersion: unsealed.body.version, envelopeType: 'WAX_SEAL' },
    });
    const resealed = await api('POST', `/letters/${letterId}/seal`, {
      userId: ALICE,
      body: { expectedVersion: unsealed.body.version + 1, envelopeType: 'WAX_SEAL' },
    });
    assertEqual(resealed.status, 200, '二次封装状态码');
    assertEqual(resealed.body.eta.breakdown.formulaText, formulaText, '换信封后 ETA 文案完全不变');
    assertEqual(resealed.body.letter.envelopeType, 'WAX_SEAL', '信封类型已更新为火漆封');

    // ───────────── F-06 寄出 + 撤回 ─────────────
    step('F-06 寄出（快照 eta_at 与 recall_deadline_at + 入队 delivery_jobs）');
    const sent = await api('POST', `/letters/${letterId}/send`, {
      userId: ALICE,
      body: { expectedVersion: resealed.body.letter.version },
    });
    assertEqual(sent.status, 200, 'POST /send 状态码');
    assertEqual(sent.body.letter.status, 'SENT', '寄出后状态');
    assert(sent.body.delivery.jobId.length > 0, `delivery jobId 已入队：${sent.body.delivery.jobId}`);
    const sentAt = new Date(sent.body.letter.sentAt).getTime();
    const recallDeadlineAt = new Date(sent.body.delivery.recallDeadlineAt).getTime();
    assertEqual(recallDeadlineAt - sentAt, Number(E2E_ENV.RECALL_WINDOW_MS), '撤回截止 = sentAt + RECALL_WINDOW_MS');
    console.log(`     撤回截止：${sent.body.delivery.recallDeadlineAt}（倒计时 ${sent.body.delivery.recallCountdownSeconds}s）`);
    console.log(`     ETA 文本：${sent.body.delivery.etaText}`);

    step('F-06 重复寄出幂等（同一 job，不重复入队）');
    const resent = await api('POST', `/letters/${letterId}/send`, {
      userId: ALICE,
      body: { expectedVersion: sent.body.letter.version },
    });
    assertEqual(resent.status, 200, '重复 /send 返回 200（幂等）');
    assertEqual(resent.body.delivery.jobId, sent.body.delivery.jobId, 'jobId 不变');

    step('F-06 撤回成功（RECALLED + 正文回到草稿态）');
    const recalled = await api('POST', `/letters/${letterId}/recall`, { userId: ALICE, body: {} });
    assertEqual(recalled.status, 200, 'POST /recall 状态码');
    assertEqual(recalled.body.letter.status, 'RECALLED', '撤回后状态');
    assertEqual(recalled.body.letter.contentMd, finalizedMd, '撤回后正文完整回到可编辑态');
    assertEqual(recalled.body.letter.recalledAt !== null, true, 'recalledAt 已写入');

    step('F-06 撤回后事件轨迹完整且无重复');
    const events = await api('GET', `/letters/${letterId}/events?order=asc`, { userId: ALICE });
    assertEqual(events.status, 200, 'GET /events 状态码');
    const eventTypes = events.body.items.map((item) => item.type);
    console.log(`     事件序列：${eventTypes.join(' → ')}`);
    assert(eventTypes.includes('letter.created'), '存在 letter.created');
    assert(eventTypes.includes('letter.sealed'), '存在 letter.sealed');
    assert(eventTypes.includes('letter.unsealed'), '存在 letter.unsealed');
    assert(eventTypes.includes('letter.sent'), '存在 letter.sent');
    assert(eventTypes.includes('letter.recalled'), '存在 letter.recalled');
    assertEqual(eventTypes.filter((type) => type === 'letter.recalled').length, 1, 'letter.recalled 恰好 1 条');

    // ───────────── 第二封信：完整送达 + 拆阅 + 回信 ─────────────
    step('F-06 再写一封并寄出（走延迟送达）');
    const second = await api('POST', '/letters', {
      userId: ALICE,
      body: { recipientId: BOB, subject: '第二封：关于十一月的风', contentMd: '小博：\n\n风把梧桐叶吹到窗台上。', envelopeType: 'LINEN' },
    });
    assertEqual(second.status, 201, '第二封创建状态码');
    const secondId = second.body.id;
    const secondSeal = await api('POST', `/letters/${secondId}/seal`, {
      userId: ALICE,
      body: { expectedVersion: second.body.version, envelopeType: 'LINEN' },
    });
    assertEqual(secondSeal.status, 200, '第二封封装状态码');
    const secondSend = await api('POST', `/letters/${secondId}/send`, {
      userId: ALICE,
      body: { expectedVersion: secondSeal.body.letter.version },
    });
    assertEqual(secondSend.status, 200, '第二封寄出状态码');
    assertEqual(secondSend.body.letter.status, 'SENT', '第二封进入 SENT');
    const secondEtaAt = new Date(secondSend.body.letter.etaAt).getTime();
    const chainStartedAt = Date.now();

    step('F-06 等待投递（压缩 30h → 约 30s）');
    const delivered = await waitUntil(
      async () => api('GET', `/letters/${secondId}`, { userId: ALICE }),
      (response) => response.body?.status === 'DELIVERED',
      { timeoutMs: 45000, intervalMs: 400, label: '等待 DELIVERED' },
    );
    const deliverMs = Date.now() - chainStartedAt;
    assertEqual(delivered.body.status, 'DELIVERED', '信件已按计划送达');
    console.log(`     实际送达耗时 ≈ ${(deliverMs / 1000).toFixed(1)}s（etaAt 距今 ${((secondEtaAt - chainStartedAt) / 1000).toFixed(1)}s）`);
    assert(delivered.body.deliveredAt !== null, `deliveredAt 已写入：${delivered.body.deliveredAt}`);

    step('F-06 送达后撤回 → 409 INVALID_STATE_TRANSITION + details.reason=DELIVERED');
    const recallAfterDelivery = await api('POST', `/letters/${secondId}/recall`, { userId: ALICE, body: {} });
    assertEqual(recallAfterDelivery.status, 409, '送达后撤回状态码');
    assertEqual(recallAfterDelivery.body.error.code, 'INVALID_STATE_TRANSITION', '送达后撤回错误码');
    assertEqual(recallAfterDelivery.body.error.details.reason, 'DELIVERED', '送达后撤回细分原因');
    assertEqual(recallAfterDelivery.body.error.details.currentStatus, 'DELIVERED', '错误体附带当前状态');

    step('F-06 delivery.delivered 事件恰好 1 条');
    const secondEvents = await api('GET', `/letters/${secondId}/events?order=asc`, { userId: ALICE });
    const deliveredCount = secondEvents.body.items.filter((item) => item.type === 'delivery.delivered').length;
    assertEqual(deliveredCount, 1, 'delivery.delivered 事件条数');

    step('F-07 小博拆阅（两次幂等：openedAt 相同，状态 OPENED）');
    const openFirst = await api('POST', `/letters/${secondId}/open`, { userId: BOB, body: {} });
    assertEqual(openFirst.status, 200, '首次拆阅状态码');
    assertEqual(openFirst.body.receipt.isFirstOpen, true, '首次拆阅 isFirstOpen=true');
    assertEqual(openFirst.body.letter.status, 'OPENED', '拆阅后状态');
    const firstOpenedAt = openFirst.body.receipt.openedAt;

    const openSecond = await api('POST', `/letters/${secondId}/open`, { userId: BOB, body: {} });
    assertEqual(openSecond.status, 200, '二次拆阅状态码');
    assertEqual(openSecond.body.receipt.isFirstOpen, false, '二次拆阅 isFirstOpen=false');
    assertEqual(openSecond.body.receipt.openedAt, firstOpenedAt, '两次拆阅 openedAt 完全一致');

    const openedEvents = await api('GET', `/letters/${secondId}/events?order=asc`, { userId: BOB });
    const openEventCount = openedEvents.body.items.filter((item) => item.type === 'letter.opened').length;
    assertEqual(openEventCount, 1, 'letter.opened 事件只有 1 条');

    step('F-07 非收信人拆阅 → 403 FORBIDDEN');
    const carolOpen = await api('POST', `/letters/${secondId}/open`, { userId: CAROL, body: {} });
    assertEqual(carolOpen.status, 403, '非收信人拆阅状态码');
    assertEqual(carolOpen.body.error.code, 'FORBIDDEN', '非收信人拆阅错误码');

    step('F-07 小博回信（服务端自动生成引用模板）');
    const reply = await api('POST', `/letters/${secondId}/reply`, {
      userId: BOB,
      body: { subject: 'Re: 第二封：关于十一月的风' },
    });
    assertEqual(reply.status, 201, 'POST /reply 状态码');
    assert(reply.body.threadId === secondId, `threadId 指向原信（${reply.body.threadId}）`);
    assertEqual(reply.body.letter.replyToId, secondId, '回信 replyToId');
    assert(
      typeof reply.body.letter.contentMd === 'string' && reply.body.letter.contentMd.startsWith('> '),
      '回信草稿自动带引用块（以 "> " 开头）',
    );
    console.log(`     回信草稿正文首行：${String(reply.body.letter.contentMd).split('\n')[0]}`);
    assert(
      reply.body.letter.quote !== null && reply.body.letter.quote.sourceLetterId === secondId,
      '回信草稿挂上了引用来源（quote.sourceLetterId）',
    );
    const replyId = reply.body.letter.id;

    step('F-07 小博填写回信正文并自动保存（PATCH 后引用仍在）');
    const filledReply = await api('PATCH', `/letters/${replyId}`, {
      userId: BOB,
      body: { expectedVersion: reply.body.letter.version, contentMd: '阿黎：\n\n风也吹到了成都。' },
    });
    assertEqual(filledReply.status, 200, '回信草稿 PATCH 状态码');
    assertEqual(filledReply.body.contentMd, '阿黎：\n\n风也吹到了成都。', '回信正文保存成功');
    assert(
      filledReply.body.quote !== null && filledReply.body.quote.sourceLetterId === secondId,
      '保存后引用关系不变（quote 仍指向原信）',
    );

    step('F-07 对话串（阿黎视角）含两封，顺序为原信→回信');
    const threadForAlice = await api('GET', `/letters/${secondId}/thread`, { userId: ALICE });
    assertEqual(threadForAlice.status, 200, 'GET /thread 状态码');
    assertEqual(threadForAlice.body.items.length, 2, '对话串条目数');
    assertEqual(threadForAlice.body.items[0].id, secondId, '第一项是原信');
    assertEqual(threadForAlice.body.items[1].id, replyId, '第二项是回信');
    assertEqual(threadForAlice.body.myRole, 'sender', '阿黎视角 myRole');

    step('F-07 回信草稿归属：出现在小博（回信人）的草稿箱，不出现在阿黎草稿箱');
    const bobDrafts = await api('GET', '/letters?box=drafts', { userId: BOB });
    assertEqual(bobDrafts.status, 200, 'GET /letters?box=drafts（小博）状态码');
    assert(
      bobDrafts.body.items.some((item) => item.id === replyId),
      '回信草稿出现在小博的草稿箱（草稿归属回信人）',
    );
    const aliceDrafts = await api('GET', '/letters?box=drafts', { userId: ALICE });
    assertEqual(aliceDrafts.status, 200, 'GET /letters?box=drafts（阿黎）状态码');
    assert(
      !aliceDrafts.body.items.some((item) => item.id === replyId),
      '回信草稿不会出现在阿黎的草稿箱',
    );

    step('F-07 空态指引：对话串只有一封时接口返回 1 条');
    const threadSingle = await api('GET', `/letters/${letterId}/thread`, { userId: ALICE });
    assertEqual(threadSingle.status, 200, '已撤回信件的 thread 状态码');
    assertEqual(threadSingle.body.items.length, 1, '单封信的对话串条目数');

    // ───────────── 反例 3：超窗撤回 ─────────────
    step('反例：超过撤回窗口 → 409 RECALL_WINDOW_EXPIRED');
    const third = await api('POST', '/letters', {
      userId: ALICE,
      body: { recipientId: BOB, subject: '第三封：用来测超窗', contentMd: '这封信会被测试超窗撤回。' },
    });
    const thirdSeal = await api('POST', `/letters/${third.body.id}/seal`, {
      userId: ALICE,
      body: { expectedVersion: third.body.version },
    });
    const thirdSend = await api('POST', `/letters/${third.body.id}/send`, {
      userId: ALICE,
      body: { expectedVersion: thirdSeal.body.letter.version },
    });
    assertEqual(thirdSend.status, 200, '第三封寄出状态码');
    const expired = await api('POST', `/dev/letters/${third.body.id}/expire-recall-window`, {
      userId: ALICE,
      body: {},
    });
    assertEqual(expired.status, 200, 'dev/expire-recall-window 状态码');
    const recallExpired = await api('POST', `/letters/${third.body.id}/recall`, { userId: ALICE, body: {} });
    assertEqual(recallExpired.status, 409, '超窗撤回状态码');
    assertEqual(recallExpired.body.error.code, 'RECALL_WINDOW_EXPIRED', '超窗撤回错误码');

    // ───────────── 补偿投递（停 poller） ─────────────
    step('补偿链路：停掉 poller 后仍能靠补偿扫描送达');
    const stopPoller = await api('POST', '/dev/delivery/stop', { userId: ALICE, body: {} });
    assertEqual(stopPoller.status, 200, 'dev/delivery/stop 状态码');
    assertEqual(stopPoller.body.poller, 'stopped', 'poller 已停止');

    const fourth = await api('POST', '/letters', {
      userId: ALICE,
      body: { recipientId: BOB, subject: '第四封：补偿链路', contentMd: '这封信要靠补偿扫描送达。' },
    });
    const fourthSeal = await api('POST', `/letters/${fourth.body.id}/seal`, {
      userId: ALICE,
      body: { expectedVersion: fourth.body.version },
    });
    const fourthSend = await api('POST', `/letters/${fourth.body.id}/send`, {
      userId: ALICE,
      body: { expectedVersion: fourthSeal.body.letter.version },
    });
    assertEqual(fourthSend.status, 200, '第四封寄出状态码（poller 已停）');

    const compensateStartedAt = Date.now();
    const compensated = await waitUntil(
      async () => api('GET', `/letters/${fourth.body.id}`, { userId: ALICE }),
      (response) => response.body?.status === 'DELIVERED',
      { timeoutMs: 60000, intervalMs: 400, label: '等待补偿送达' },
    );
    const compensateMs = Date.now() - compensateStartedAt;
    assertEqual(compensated.body.status, 'DELIVERED', 'poller 停止时由补偿扫描完成送达');
    console.log(`     补偿送达耗时 ≈ ${(compensateMs / 1000).toFixed(1)}s（补偿间隔 ${E2E_ENV.COMPENSATION_INTERVAL_MS}ms）`);

    const fourthEvents = await api('GET', `/letters/${fourth.body.id}/events?order=asc`, { userId: ALICE });
    assertEqual(
      fourthEvents.body.items.filter((item) => item.type === 'delivery.delivered').length,
      1,
      '补偿送达的 delivery.delivered 事件恰好 1 条',
    );

    const startPoller = await api('POST', '/dev/delivery/start', { userId: ALICE, body: {} });
    assertEqual(startPoller.status, 200, 'dev/delivery/start 状态码');

    // ───────────── Web 构建产物 ─────────────
    step('Web 构建产物存在且可访问');
    assertFileExists(resolve(WEB_DIST, 'index.html'), 'apps/web/dist/index.html 存在');
    const assetDir = resolve(WEB_DIST, 'assets');
    assertFileExists(assetDir, 'apps/web/dist/assets 目录存在');
    const assetFiles = readdirSync(assetDir);
    const jsFile = assetFiles.find((name) => name.endsWith('.js'));
    const cssFile = assetFiles.find((name) => name.endsWith('.css'));
    assert(typeof jsFile === 'string', `JS bundle 存在：${jsFile ?? '(缺失)'}`);
    assert(typeof cssFile === 'string', `CSS bundle 存在：${cssFile ?? '(缺失)'}`);

    const staticPort = 3311;
    const server = createServer((req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0];
      const target = urlPath === '/' ? '/index.html' : urlPath;
      const filePath = join(WEB_DIST, target);
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        res.writeHead(404).end('not found');
        return;
      }
      const contentType = MIME[extname(filePath)] ?? 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType });
      createReadStream(filePath).pipe(res);
    });
    await new Promise((resolvePromise) => server.listen(staticPort, '127.0.0.1', resolvePromise));
    try {
      const indexResponse = await fetch(`http://127.0.0.1:${staticPort}/`);
      assertEqual(indexResponse.status, 200, 'Web index.html 返回 200');
      const indexHtml = await indexResponse.text();
      assert(indexHtml.includes('id="root"'), 'index.html 含挂载点 #root');

      const jsResponse = await fetch(`http://127.0.0.1:${staticPort}/assets/${jsFile}`);
      assertEqual(jsResponse.status, 200, 'JS bundle 返回 200');
      const jsSize = (await jsResponse.text()).length;
      assert(jsSize > 10000, `JS bundle 体积正常（${jsSize} 字节）`);

      const cssResponse = await fetch(`http://127.0.0.1:${staticPort}/assets/${cssFile}`);
      assertEqual(cssResponse.status, 200, 'CSS bundle 返回 200');
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`\n══════ e2e 全部通过（耗时 ${elapsed}s）══════`);
    return 0;
  } catch (error) {
    console.error(`\n❌ e2e 失败：${error instanceof Error ? error.message : String(error)}`);
    const failures = getFailures();
    if (failures.length > 0) {
      console.error('\n失败断言清单：');
      for (const item of failures) console.error(`  - ${item}`);
    }
    console.error('\n─── API 进程最近日志 ───');
    console.error(logs.join('').split('\n').slice(-40).join('\n'));
    return 1;
  } finally {
    cleanup();
    await sleep(200);
  }
}

/** 静态服务器 MIME 表。 */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
