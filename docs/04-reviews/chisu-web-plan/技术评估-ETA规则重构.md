# 技术评估 · ETA 规则重构（首信即达 / 次数-时长系数 / 贴邮票）

> 作者：架构师（高见远） · 状态：**评估稿，未改动任何代码**
> 基线：`docs/04-reviews/chisu-web-plan/增量设计-F04-F07.md`（下称「原设计」）+ 当前仓库实现
> 评估对象：新 ETA 模型三提案 —— ①首信即达 ②后续 ETA = 基础时长 × 系数（由通信次数 n + 认识天数 d 决定，单调不增）③贴邮票降低系数
> 约定：所有结论均给 **文件:行号** 证据；标 **【已有】** 表示代码已具备，**禁止重复实现**。

---

## 1. 结论摘要

| 项 | 结论 |
|---|---|
| 整体可行性 | **可行**。当前 ETA 是纯函数 + send 时快照，规则替换属「换实现不动骨架」；真正的难点不在公式，而在 **首信即达与撤回窗口的语义冲突** 与 **n/d 数据源缺位**。 |
| 必须新增的数据 | ① `relationships.firstSentAt`（d 的起算点，当前**不存在**）② `relationships.sentCount` / `acceptedCount`（n 的口径，现有 `letter_count` **从未被业务写入**）③ `letters.etaRuleVersion`（规则版本共存，当前只藏在 JSON 快照里）④ 邮票：`users.stampBalance` + `stamp_ledger` 独立流水表（**强烈不建议**在 letter 行加 `stamp_count`）⑤ `letters.stampAppliedCount`（已消耗张数，供审计与「撤回退邮票」） |
| 硬冲突数量 | **2 个**：<br>① 首信即达（ETA=0）⇒ 送达即关窗 ⇒ **首信必然不可撤回**（`recall.ts:35` + `letter-state-machine.ts:150`）<br>② 「贴邮票把 ETA 降到 10min」⇒ 撤回窗口名义 30min 实际被 ETA 压缩到 10min（`recall.ts:22-24`）—— **代码已覆盖，但产品未告知用户**，属产品冲突非技术缺陷 |
| 已有能力（勿重做） | ① 零延迟压缩 `SENT→DELIVERED` 同跳：**已有但当前是死代码**（`delivery.service.ts:169-200` 先跳 IN_TRANSIT）<br>② `computeEffectiveRecallDeadline = min(deadline, eta)`：**已有**（`recall.ts:22`）<br>③ `computeRecallCountdownSeconds`：**已有**（`recall.ts:41`）<br>④ send 时快照不追溯：**已有**（`letter.service.ts:616`） |
| 总工作量 | **12 ~ 16 人日**（P0 = 6~8 人日，P1 = 4~5 人日，P2 = 2~3 人日） |
| 会被打破的测试 | **16 个用例 / 4 个文件**（+1 个 e2e 脚本 3 处断言） |

**一句话结论（IP 定位）**：当前 ETA 的距离完全来自用户资料 `city`/`country` 字段（`eta.ts:140-143`、`schema.prisma:16-17`），**与 IP 定位无关；IP 定位不是 ETA 的前置条件**。若未来引入 IP，只能放在「安全风控 / 城市建议填充 / 展示」层，**不得进入投递时长计算链路**（理由见 §2.7）。

---

## 2. 现状勘察结论（逐条带证据）

### 2.1 数据可得性 —— n 与 d 都不完整

| 需求 | 现状 | 证据 | 判定 |
|---|---|---|---|
| 表存在 | `relationships` 表存在 | `schema.prisma:33-45` | ✅ |
| `stage` | 有，`ACQUAINTED \| FAMILIAR` | `schema.prisma:37` | ✅ 可用（作为基础时长来源或与 n/d 并行） |
| `createdAt` | 有（关系记录创建时间） | `schema.prisma:39` | ⚠️ **语义不等于「认识起点」**：关系记录由 seed 预埋（`seed.ts:51-58`），业务代码**没有任何地方创建 relationship**（全仓 `grep relationship.create\|relationship.upsert` 在 `apps/api/src` 下 **0 命中**），故 `createdAt` 是「种子导入时刻」，无法作为 d 的起算点 |
| `letterCount` | **有列，但业务侧从不写入** | 定义 `schema.prisma:38`；写入仅 `seed.ts:55-56`（来自 `dev-fixtures.ts:63-64` 的硬编码 `1`/`0`）；`apps/api/src` 全仓无 `letterCount` 读/写 | ❌ **实质缺失**：n 目前是死字段 |
| `firstSentAt` / 首封信时间 | **不存在** | `schema.prisma:33-45` 无此列 | ❌ **必须新增** |
| `letters` 的 ETA 快照 | 有 `etaAt`（实际由 seal 写入）、`etaSnapshot`（JSON 全文）、`deliveryRuleSnapshot`（JSON 版本串） | `schema.prisma:59-61`；写入 `letter.service.ts:437-439` | ⚠️ 版本信息**只存在于 JSON 字符串内**（`letter.service.ts:439` → `letter-eta.service.ts:116-121`），SQL 层不可过滤、不可索引 |
| `letters` 的规则版本列 | **不存在** | `schema.prisma:48-86` 无 `eta_rule_version` | ❌ **建议新增**（见 §2.3） |
| 邮票余额 / 流水 | **完全不存在** | `schema.prisma` 全文无 `stamp` 相关（`grep stamp` 0 命中） | ❌ **必须新建** |

**需要新增的字段/表清单（最小集）**

```prisma
model Relationship {
  // ... 现有字段保留
  firstSentAt DateTime? @map("first_sent_at") // d 的起算点：本关系第一封信「寄出」成功时刻
  sentCount   Int       @default(0) @map("sent_count")     // n 口径 A：寄出数（含被撤回）
  acceptedCount Int     @default(0) @map("accepted_count") // n 口径 B：送达数（不含撤回）
}

model Letter {
  etaRuleVersion   String? @map("eta_rule_version")   // 'eta-v1' | 'eta-v2'，SQL 可查
  stampAppliedCount Int    @default(0) @map("stamp_applied_count") // 本信消耗邮票张数（审计/退款）
  isFirstLetter    Boolean @default(false) @map("is_first_letter") // 首信标记（幂等依赖，见 §4）
}

model User {
  stampBalance Int @default(0) @map("stamp_balance") // 便于快速校验；权威在流水表
}

model StampLedger {          // 消耗型道具权威流水（不可变）
  id        String   @id
  userId    String   @map("user_id")
  delta     Int                        // 负=消耗，正=发放/退回
  reason    String                     // 'SEND_APPLY' | 'RECALL_REFUND' | 'GRANT'
  letterId  String?  @map("letter_id")
  idemKey   String   @unique @map("idem_key")  // 幂等键：stamp:<letterId>:<action>
  createdAt DateTime @default(now()) @map("created_at")
  @@index([userId, createdAt])
  @@map("stamp_ledger")
}
```

**历史数据回填方案**

| 数据 | 回填方式 | 说明 |
|---|---|---|
| `letter_count` → `sentCount` | `SELECT COUNT(*) FROM letters WHERE sender_id=? AND recipient_id=? AND sent_at IS NOT NULL` | 一次性 migration script；当前值不可信应**全部重算** |
| `acceptedCount` | 同上 + `AND delivered_at IS NOT NULL AND recalled_at IS NULL` | |
| `firstSentAt` | `SELECT MIN(sent_at) FROM letters WHERE (sender,recipient) 任一方向 AND sent_at IS NOT NULL` | **两个方向都要算**（回信也是通信，见 §10 待确认口径） |
| 存量 seed 信（1 封 DELIVERED） | 由上面 SQL 自然带出：`firstSentAt = now-3d`，`sentCount=1` | `seed.ts:87-119` 的种子信 `sentDaysAgo:3`（`dev-fixtures.ts`）→ 该关系 n=1、d=3 天，**不会命中「首信即达」分支**，符合预期 |
| `letters.etaRuleVersion` | 存量行统一回填 `'eta-v1'`（来自 `eta_snapshot` JSON 的 `ruleVersion`，回填失败则取 `'eta-v1'` 兜底） | 保证旧在途信走旧规则 |

> **风险提示**：`relationships` 表**当前不会被业务创建**（只有 seed）。新规则要在 `send` 时 `upsert` 关系并累加计数，这是一条**新增的写路径**，必须纳入事务（见 §6）。

### 2.2 首信即达的竞态 —— 零延迟压缩「有代码但走不到」

**状态机侧【已有】**（`letter-state-machine.ts:167-173`）：
```ts
// 零延迟压缩：ETA 已过时允许 SENT 直达 DELIVERED（同一事务内 IN_TRANSIT 与 DELIVERED 同跳）
if (action === 'ADVANCE' && from === 'SENT' && to === 'DELIVERED') {
  const etaAt = ctx.etaAt ?? null;
  if (etaAt !== null && etaAt.getTime() <= ctx.now.getTime()) {
    return { ok: true, nextStatus: 'DELIVERED', sideEffects: [...ACTION_SIDE_EFFECTS.ADVANCE] };
  }
}
```
- 结论：**状态机允许 `SENT → DELIVERED` 一跳**，且 `ACTION_SIDE_EFFECTS.ADVANCE = ['EMIT_DELIVERY']`（`letter-state-machine.ts:50`）只有一条副作用标签。

**投递服务侧【实现路径与状态机不匹配】**（`delivery.service.ts:169-211`）：
- `169-200`：`SENT` 先无条件跳 `IN_TRANSIT`（写 `delivery.transit` 事件，`189-198`）；
- `203-211`：再判 `etaAt <= now`，不达则**把 job 退回 PENDING**、`runAt = etaAt`，返回 `in_transit`；
- 因此即便 `etaAt <= now`，实际执行序列是 **`SENT→IN_TRANSIT`（事件1）→`IN_TRANSIT→DELIVERED`（事件2）** —— 两跳、两条事件、两个事务周期（若第一轮 `runAt > now` 则更慢）。
- `delivery.service.ts:213` 调用 `assertTransition(workingStatus, 'DELIVERED', ...)`，此处 `workingStatus` **必为 `'IN_TRANSIT'`**（169-200 已改写），所以状态机 `168` 行那个 `from === 'SENT'` 分支**永远不命中 = 死代码**。
- 唯一会走 `SENT→DELIVERED` 的直接调用是 `delivery.service.spec.ts:35` 的纯函数单测（`patch: { etaAt: past }`），**生产路径从不触发**。

**首信即达在 send 事务内的真实行为（推导）**：
1. `letter.service.ts:619-684` 事务：置 `SENT` + `upsertPending(letterId, etaAt)`（`633`）；
2. `letter.service.ts:687` 事务后 `scheduler.wake()` → poller 立即扫；
3. `delivery.service.ts:120-122`：`job.runAt(=etaAt) > now`？**ETA=0 时 false**，继续；
4. `125-130` 抢锁 `PENDING→ACTIVE`；
5. `133` 起新事务 → `169-200` 跳 `IN_TRANSIT` → `203` `etaAt<=now` 成立 → `225` 跳 `DELIVERED`。
→ **结果：`SENT → IN_TRANSIT → DELIVERED` 两跳在同一 poller tick 内连续完成，但分属两个 `letter.updateMany`（同一事务内，`182` 和 `225`），写 `2` 条事件（`delivery.transit` + `delivery.delivered`），`version` 自增 2**。
→ **竞态窗口**：send 返回时 `status` 仍是 `SENT`（`letter.service.ts:620-629` 写完就 return），前端会看到一个短暂的「已寄出但在途中」状态；随后异步变 `DELIVERED`。若前端拿 send 响应做 UI 决策（如 `SealPage` 显示撤回按钮），**会先显示可撤回再闪断**。

**要真正实现「同跳 + 单事件」，改动点**：`delivery.service.ts:169` 需要前置判断 —— 若 `fresh.etaAt <= now` 则**跳过 IN_TRANSIT 直接走 DELIVERED 分支**，并让状态机 `168` 分支生效（传 `from='SENT', to='DELIVERED'`）。**评估：0.5 人日，风险低，但会打破 `delivery.service.spec.ts:46` 的事件条数断言（见 §8）**。

### 2.3 首信即达 × 撤回 30min 的硬冲突 —— 判定顺序证据

**证据链（撤回必然 409）**：

| 顺序 | 位置 | 逻辑 |
|---|---|---|
| ① | `letter.service.ts:848-858` `evaluateRecallFacts()` | `openedAt !== null` → `reason=OPENED`；`deliveredAt !== null` → `reason=DELIVERED`；`status ∉ {SENT,IN_TRANSIT}` → `reason=STATE` |
| ② | `letter-state-machine.ts:146-153` | 同序（`openedAt` 先判、`deliveredAt` 后判） |
| ③ | `permissions.ts:63-66` | 前端 `recallUnavailableReason` 同序 |
| ④ | `recall.ts:33-37` `isRecallable` | `status ∉ {SENT,IN_TRANSIT}` → false；`deliveredAt !== null` → false |

**结论**：ETA=0 且已 `DELIVERED` ⇒ 命中 ①的 `deliveredAt !== null` 分支 ⇒ 返回 `409 INVALID_STATE_TRANSITION` / `details.reason='DELIVERED'`。**首信 100% 不可撤回，与 30min 窗口无关**（窗口判据在 ③之后的 `letter.service.ts:756`，根本走不到）。

**三方案对比**

| 维度 | **A. 首信最小延迟 N 分钟** | **B. ETA=0 但延迟写 `delivered_at`** | **C. 接受不可撤回** |
|---|---|---|---|
| 机制 | 首信 `etaAt = now + N`（N 取 `min(RECALL_WINDOW, 5min)` 之类），撤回窗口 = `min(W, N)` | `status` 立即 `DELIVERED`，但 `deliveredAt` 写为 `now + N`（未来时间），`isRecallable` 额外要求 `deliveredAt > now` | 不改代码，产品上说明「第一封信寄出即达，不可撤回」 |
| 状态机侵入 | **零**（仍走正常两跳/可优化为同跳） | **中**：必须新增「`deliveredAt` 是未来时间」的语义，`evaluateRecallFacts` 要区分「逻辑送达」与「时间戳送达」；`buildDetail` 对外暴露未来 `deliveredAt` 会污染 `canOpen`（`permissions.ts:56` `canOpen = status==='DELIVERED' && openedAt===null`）→ **收件人能在 N 分钟内拆阅一封"已送达"的信** | **零** |
| 事件侵入 | 零（`delivery.delivered` 正常 1 条） | **高**：需写 `delivery.delivered` 但同时保持「可撤回」，语义自相矛盾；UI 需展示「已送达，但 N 分钟内仍可撤回」 | 零 |
| 撤回判据侵入 | **零**（`deliveredAt === null` 天然成立，`recall.ts:35` 直接放行） | **高**：`isRecallable`/`evaluateRecallFacts`/`computePermissions` **三处**都要改，且前端 `recallUnavailableReason` 要新增分支 | 零 |
| 数据一致性 | 好 | **差**：`deliveredAt` 是未来时间违反 `schema.prisma:66` 语义；排序/统计/`recipientId+status+deliveredAt` 索引（`schema.prisma:82`）都会受影响 | 好 |
| 用户感知 | 「第一封信约 3 分钟送到，可撤回」 | 「立刻送达但能撤回」—— 与「慢递」产品定位矛盾 | 「立刻送达，不能反悔」，首信仪式感强但**用户误触无退路** |
| 测试影响 | 需新增「首信 etaAt ≈ now+N」用例；现有用例基本不破 | 需重写撤回判据全部用例（≥6 个） | 现有用例不破，但需新增「首信 recall → 409」用例 |
| 工作量 | **2 人日** | **6~8 人日** | **0.5 人日** |

**推荐：A（首信最小延迟）**。
理由：
1. 唯一「零侵入」的方案 —— 撤回判据、状态机、事件、前端权限全部不动（`recall.ts:35` 已天然满足）；
2. N 可以极小（`N = 180s`，与系统笔友 `SYSTEM_LETTER_ETA_SECONDS=180` 同量级，`env.schema.ts:45`），用户感知仍是「几乎立刻到」，但**保留了 3 分钟反悔窗口**；
3. 与现有 env 体系天然兼容：新增 `FIRST_LETTER_MIN_ETA_SECONDS`（默认 180），测试压缩时钟下自动缩短（`eta.ts:147` 的 `hourScale` 除法对首信分支同样适用，但首信用秒不需要压缩）；
4. **产品兜底**：若产品坚持「0 秒」体感，可令 `N = 60s`，并把 UI 文案写成「第一封信几乎立刻送达 · 60 秒内可撤回」。

**方案 B 明确否决**：它会让 `deliveredAt` 出现未来时间，直接破坏 `canOpen`（`permissions.ts:56`）、`LetterSummary` 排序、以及 `schema.prisma:82` 索引的语义，且 `delivery.delivered` 事件含义被污染 —— 收益（0 秒）与代价（6~8 人日 + 多处语义破窗）严重不匹配。

### 2.4 快照与版本共存【已做到，需补列】

| 检查项 | 证据 | 结论 |
|---|---|---|
| send 是否用快照、不重算 | `letter.service.ts:615-616`：`const etaAt = current.etaAt; // 用封装时快照，不重算` | ✅ **已做到** |
| 快照何时写入 | `letter.service.ts:437-439`（seal 事务写 `etaAt` / `etaSnapshot` / `deliveryRuleSnapshot`） | ⚠️ 实为 **seal 时快照**（DR 写的是 seal） |
| 有没有重算路径 | `delivery.service.ts:203`：`fresh.etaAt ?? job.runAt`，只读不重算 | ✅ 投递链路不重算 |
| 规则版本是否落 SQL 列 | `schema.prisma:61` `delivery_rule_snapshot` 是 JSON 字符串；`letter.mapper.ts:99` 只解析 `etaSnapshot` | ⚠️ **仅 JSON 内**（`EtaResult.ruleVersion`，`eta.ts:70`） |
| 旧在途信是否会被新规则影响 | 不受影响 —— 投递只读 `letters.eta_at`（`delivery.service.ts:203`），`advanceDelivery` 从不调用 `computeEta` | ✅ **零追溯风险** |

**结论**：**「已寄出信件不追溯」这一点代码已经保证，不需要新增逻辑**。唯一需要补的是 `letters.etaRuleVersion` 列，作用不是「让旧信不被改」（已保证），而是：
1. 运营可 SQL 统计「v1 / v2 各多少封在途」；
2. 支持未来「重算/灰度对比」；
3. `migration` 时能明确回填。

另需明确一条**新的决策**（原设计没覆盖）：
> **seal 时快照、send 时不重算** 意味着「用户在 DRAFT 停留 3 天后再 seal→send，ETA 仍按 seal 那一刻算」。这对新规则（依赖 n/d）**是正确且必须的** —— 否则会出现「同一次通信的 n 在 seal 与 send 之间变化导致 ETA 抖动」。但反过来也产生一个产品缺陷：**seal 后关系升级（如 n 从 1→2），该信仍按旧 n 计算**。建议产品确认：这是可接受的吗？（见 §10）

### 2.5 贴邮票建模 —— 三方案对比

| 方案 | 结构 | 优点 | 缺点 | 判定 |
|---|---|---|---|---|
| **S1. letter 行加 `stampCount`** | `letters.stamp_count Int` | 改动最小；与 `envelopeType`（`schema.prisma:58`）风格一致 | **无余额概念** → 无法防刷（用户可在 100 封草稿上各写 99 张）；无流水 → 客服无法排查；无退款依据 | ❌ **否决** |
| **S2. `users.stampBalance` 单列** | 只在 user 上加余额 | 简单 | 无流水 → 无法审计/对账/退款；并发扣减只能靠 `updateMany({where:{balance: {gte: n}}})`，SQLite 下可用但**无法知道「为什么少了」** | ⚠️ 可做最小版，但**不建议单用** |
| **S3. `users.stampBalance` + `stamp_ledger` 流水（推荐）** | 余额做快校验，流水做权威 | 可审计、可退款、可幂等（`idemKey` 唯一）、可统计消耗率；与现有「`letter_events` 幂等键」哲学一致（`schema.prisma:112` `event_key @unique`） | 多一张表 + 一次插入 | ✅ **推荐** |

**推荐实现（与现有「事务内条件 updateMany + count===0 视为失败」风格一致）**

```ts
// apps/api/src/modules/letter/letter-stamp.service.ts（新增）
async consumeForSend(
  tx: PrismaTx, letterId: string, userId: string, count: number, now: Date,
): Promise<{ ok: true } | { ok: false; code: 'INSUFFICIENT_STAMPS' | 'STAMP_ALREADY_APPLIED' }> {
  if (count <= 0) return { ok: true };

  // 1) 幂等：同一封信只允许消耗一次（unique idemKey 兜底）
  const idemKey = `stamp:${letterId}:SEND_APPLY`;
  const dup = await tx.stampLedger.findUnique({ where: { idemKey } });
  if (dup !== null) return { ok: false, code: 'STAMP_ALREADY_APPLIED' };

  // 2) 原子扣减：条件更新，余额不足则 count===0
  const deducted = await tx.user.updateMany({
    where: { id: userId, stampBalance: { gte: count } },   // ← 关键：把校验下推到 WHERE
    data: { stampBalance: { decrement: count } },
  });
  if (deducted.count === 0) return { ok: false, code: 'INSUFFICIENT_STAMPS' };

  // 3) 写流水（idemKey unique 兜底并发重复）
  await tx.stampLedger.create({ data: { id: ulid(), userId, delta: -count, reason: 'SEND_APPLY', letterId, idemKey, createdAt: now } });
  return { ok: true };
}
```

**必须遵守的 4 条硬约束**

| # | 约束 | 理由 |
|---|---|---|
| 1 | 扣减与 `letter.updateMany({status:'SEALED'→'SENT'})` **同一事务** | 否则出现「邮票扣了但信没寄出」（现有 send 已是单事务：`letter.service.ts:619-684`） |
| 2 | 校验必须写在 `where` 里（`stampBalance: { gte: count }`），**不能**「先 findUnique 读余额再判断」 | 读后写在并发下会超卖；这与 `delivery-job.repo.ts:77-83` `claimPending` 的抢锁风格一致 |
| 3 | `idemKey` 唯一约束 + `stamp_applied_count` 幂等标记双保险（现有 `eventKey` 同款做法，`schema.prisma:112`） | 防双击/重试重复扣 |
| 4 | 撤回时**按 `letter.stampAppliedCount` 原路退回**（写 `RECALL_REFUND` 正 delta），且同事务 | 否则撤回白赚 |

**防刷补充要求**
- 贴邮票上限：`min(用户配置上限, 上限常量)`，例如 `MAX_STAMPS_PER_LETTER = 3`；服务端校验，不信任前端；
- 邮票来源需有 `GRANT` 流水（本轮可为 seed/运营发放），**禁止**直接 `UPDATE users SET stamp_balance = 999`；
- 每封信的 `stampAppliedCount` 只允许在 `SEALED` 状态变更，`SENT` 后不可再加（贴邮票必须在 send 之前或 send 请求内一次性提交）。

### 2.6 撤回窗口与 ETA 的联动【已覆盖，缺产品提示】

| 检查项 | 证据 | 结论 |
|---|---|---|
| 生效截止 = `min(deadline, eta)` | `recall.ts:22-24` `computeEffectiveRecallDeadline` | ✅ **已有** |
| 倒计时按 `min` 计算 | `recall.ts:41-50` `computeRecallCountdownSeconds` | ✅ **已有** |
| 服务端权限用同一口径 | `letter-permissions.service.ts:34` → `permissions.ts:77` `recallCountdownSeconds: canRecall ? args.recallCountdownSeconds : 0` | ✅ **已有** |
| 服务端撤回判定是否也受 eta 限制 | ⚠️ **不受**：`letter.service.ts:756` 只比较 `recallDeadlineAt`，`recall.ts:37` 也只比 `recallDeadlineAt` | ⚠️ **口径不一致**：若 ETA(10min) < W(30min)，第 12 分钟时 UI 已隐藏按钮（倒计时 0），但直接调 API **仍会 200**（只要未被投递推进到 DELIVERED）。实际因 poller 会先投递（`delivery.service.ts:203`）所以大多不可撤回，但存在 poller 延迟窗口 |
| seal 响应是否给 `effectiveRecallDeadlineAt` | `letter.service.ts:519` | ✅ 已有 |

**需要补充的 2 件事**
1. **产品提示（必做，P1）**：当 `etaAt < recallDeadlineAt` 时，UI 必须显式说明「本信约 10 分钟后送达，**送达后不可撤回**」，而不是只显示「撤回剩 10:00」。当前 `RecallButton` 只显示「剩余 {formatCountdown}」（`RecallButton.tsx:54`）和「已超过撤回时限，信件在途中」（`RecallButton.tsx:28`），**没有「因送达临近而提前关闭」的文案**。
2. **服务端口径对齐（建议做，P1）**：`isRecallable` 增加 `now <= etaAt` 判据，或在 `LetterService.recallOnce` 的窗口判定（`letter.service.ts:756`）加上 `&& now <= (current.etaAt ?? Infinity)`。理由：让「API 判定」与「UI 倒计时」严格同源，避免 QA 构造出「UI 灰了但 curl 能撤回」的用例。**注意：这会改变 `recall.ts` 的语义，需同步前端（前端已用 min 口径，不破）。**

### 2.7 IP 定位 —— 明确结论

> **当前 ETA 与 IP 无关。** 距离分类只读 `EtaPlace{city,country}`（`eta.ts:42-45`、`eta.ts:86-95`），数据源是 `users.city` / `users.country`（`schema.prisma:16-17`），由 `letter-eta.service.ts:79-83` 传入。全仓 `grep -i "ip\|geo"` 在 ETA 链路 **0 命中**。

**若未来引入 IP 定位，应放在：「地理服务层（独立模块）→ 写入 `users.city/country` 作为**建议值**，需用户确认覆盖」**，用途仅限：
- 注册/完善资料时的**默认值填充建议**；
- 安全风控（异地登录）；
- 展示（「你可能在上海」）。

**不应该放进投递时长计算链路，3 个理由**：

| 理由 | 说明 |
|---|---|
| **耦合** | ETA 是前后端共用的**纯函数**（`eta.ts:106` 无 IO、无依赖）。若引入 IP（一个 IO/外部服务），`computeEta` 将无法在浏览器端本地预览，也无法在单测中不 mock 地运行 —— 直接破坏 `letter-eta.service.spec.ts` 全文件的「纯函数」前提（该文件只 `computeEta({...})`，无任何 mock） |
| **合规** | IP → 精确地理是**个人信息处理**，需要告知与授权；而 ETA 只需要「同城/跨省/跨国」三档粗粒度。用 IP 做时长计算会让「生日祝福慢递」这种轻场景背负定位合规义务 |
| **不可测** | IP 库会变（数据库更新、VPN、CDN 出口 IP），导致**同一封信在不同时间算出不同 ETA** → 破坏「快照不可追溯」的核心裁决（原设计 §5.3 规则表 + `letter.service.ts:616`）。用户看到的 ETA 会与最终送达不符 |

**架构建议**：若确需 IP，新建 `apps/api/src/core/geo/geo.service.ts`，**只写 `users.country/city` 的建议值**，`computeEta` 的签名**永远不接收 IP、不接收坐标，只接收 city/country 字符串**（保持 `eta.ts:47-59` 的 `EtaInput` 不变）。

### 2.8 新模型的技术落地 —— 公式与位置

**落点**：`packages/shared-types/src/eta.ts`（替换/并列 `computeEta`），**必须保持纯函数零 IO**。

**建议签名（v2 新增，不动 v1）**

```ts
export const ETA_RULE_VERSION_V2 = 'eta-v2';

export interface EtaV2Input {
  /** 关系序号：0 = 本关系首信 */
  nthLetter: number;              // = sentCount + 1（本信是第几封）
  /** 认识天数（可为小数），来自 now - firstSentAt */
  acquaintedDays: number;
  /** 基础时长（沿用 v1 的 stage + distance 或纯 stage） */
  baseHours: number;
  /** 邮票张数（已通过服务端校验） */
  stampCount: number;
  /** 系统笔友覆盖 */
  isSystemRecipient: boolean;
  systemEtaSeconds?: number;
  now: Date;
  hourScale?: number;
}

export interface EtaV2Result extends EtaResult {
  /** 系数明细，供 explainLines 使用 */
  countFactor: number;      // f(n)
  timeFactor: number;       // g(d)
  stampFactor: number;      // h(s)
}

/** 单调不增：f(1)=1，f(n) 递减且下界 FLOOR */
export function computeCountFactor(nthLetter: number): number;
/** 单调不增：g(0)=1，g(d) 递减且下界 FLOOR */
export function computeTimeFactor(acquaintedDays: number): number;
/** 贴邮票：h(0)=1，h(s) 递减且下界 FLOOR */
export function computeStampFactor(stampCount: number): number;

export function computeEtaV2(input: EtaV2Input): EtaV2Result;
```

**必须保证的 4 条不变量（写成单测）**

| 不变量 | 断言 |
|---|---|
| 单调不增 | `∀n: f(n+1) <= f(n)`；`∀d: g(d+1) <= g(d)`；`∀s: h(s+1) <= h(s)` |
| 有下界 | `f,g,h >= FLOOR`（建议 `FLOOR = 0.15`，避免 ETA→0 又触发 §2.2 的 0 竞态） |
| **首信不走系数** | `nthLetter === 1` → 直接返回 `etaAt = now + FIRST_LETTER_MIN_ETA_SECONDS`，**任何系数都不参与** |
| 文案一致 | `formulaText` 用**原始小时数**拼接，压缩只影响 `etaAt`（沿用 `eta.ts:147-150` 的既有做法） |

**关键设计决策：`FLOOR > 0` 是硬要求。** 若系数可趋近 0，会重新引入 §2.2 的「0 秒竞态」与 §2.3 的「不可撤回」。建议 `totalSeconds = max(FLOOR_SECONDS, baseHours*3600*f*g*h / scale)`，`FLOOR_SECONDS` 默认 `180`（与 `SYSTEM_LETTER_ETA_SECONDS` 同量级）。

**服务端权威性**：`computeEtaV2` 的输入（`nthLetter`/`acquaintedDays`/`stampCount`）**全部由服务端从 DB 读取**，DTO 只能传 `stampCount`（且必须 ≤ `MAX_STAMPS_PER_LETTER`），**前端绝不允许传 `nthLetter`/`acquaintedDays`** —— 否则可任意伪造 ETA。

---

## 3. 改造点清单

| # | 文件 | 改动类型 | 说明 | 工作量 | 分级 |
|---|---|---|---|---|---|
| 1 | `apps/api/prisma/schema.prisma` | 新增列/表 | `relationships.first_sent_at/sent_count/accepted_count`、`letters.eta_rule_version/stamp_applied_count/is_first_letter`、`users.stamp_balance`、新表 `stamp_ledger` | 0.5d | **P0** |
| 2 | `apps/api/prisma/migrations/*` | 新增 | migration + 历史回填 SQL（§2.1 表） | 0.5d | **P0** |
| 3 | `packages/shared-types/src/eta.ts` | 修改（新增 v2，保留 v1） | `computeEtaV2` + `computeCountFactor/TimeFactor/StampFactor` + `FLOOR` 常量 + `ETA_RULE_VERSION_V2` | 1.5d | **P0** |
| 4 | `packages/shared-types/src/api-contracts.ts` | 修改 | `EtaBreakdownDto`（`api-contracts.ts:36-45`）新增 `countFactor/timeFactor/stampFactor`（**可选字段**，保 v1 兼容） | 0.5d | **P0** |
| 5 | `apps/api/src/modules/letter/letter-eta.service.ts` | 修改 | `preview()`（`92-113`）改为读 `nthLetter/acquaintedDays/stampCount` 并路由到 v1/v2；`resolveStage`（`56-63`）扩展为 `resolveRelationshipContext` 返回 `{stage, sentCount, firstSentAt}` | 1.5d | **P0** |
| 6 | `apps/api/src/modules/letter/letter.service.ts` | 修改 | ①`send` 事务（`619-684`）内 `upsert` relationship + `increment sentCount` + 首封时写 `firstSentAt`；②写入 `etaRuleVersion`；③贴邮票扣减（调 `LetterStampService`） | 2d | **P0** |
| 7 | `apps/api/src/modules/letter/letter-stamp.service.ts` | **新增** | 原子扣减/退款（§2.5 代码片段），与 `delivery-job.repo.ts` 同风格 | 1d | **P0** |
| 8 | `apps/api/src/modules/delivery/delivery.service.ts` | 修改 | `169` 前置判断 `etaAt<=now` 跳 IN_TRANSIT，让 `letter-state-machine.ts:168` 分支生效（首信同跳、单事件）；`211` `runAt` 回落逻辑同步 | 1d | **P0** |
| 9 | `packages/shared-types/src/recall.ts` | 修改 | `isRecallable`（`31-38`）增加 `etaAt` 判据，与 `computeEffectiveRecallDeadline`（`22`）口径对齐（§2.6） | 0.5d | **P1** |
| 10 | `apps/api/src/modules/letter/letter.mapper.ts` | 修改 | `toEtaBreakdown`（`53-65`）透出三个系数；`mapLetterDetail`（`98-129`）透出 `stampAppliedCount` | 0.5d | **P1** |
| 11 | `apps/web/src/components/EtaBreakdown/EtaBreakdown.tsx` | 修改 | 新增「通信次数 / 认识时长 / 邮票」三行（`42-61` 的 `<dl>` 扩展）；明确「首信即达」文案 | 1.5d | **P0** |
| 12 | `apps/web/src/pages/seal/SealPage.tsx` | 修改 | 贴邮票选择器（`30-54` 新增 state 与 `sendMutation` body）；展示「因送达临近提前关闭撤回」提示（若 `etaAt < recallDeadlineAt`） | 1.5d | **P0** |
| 13 | `apps/web/src/features/delivery/useCountdown.ts` | **无需改**【已有】 | 已只用绝对时间（`17-46`）；只需调用方传 `min(deadline, etaAt)` —— 由服务端 `permissions.recallCountdownSeconds` 提供（`permissions.ts:77`） | 0 | — |
| 14 | `apps/web/src/components/RecallButton/RecallButton.tsx` | 修改 | 新增 `reason='ETA_CLOSE'` 文案「信件即将送达，撤回已关闭」（`26-30` 的 `REASON_TEXT` 扩展） | 0.5d | **P1** |
| 15 | `packages/shared-types/src/permissions.ts` | 修改 | `RecallUnavailableReason`（`7`）新增 `'ETA_CLOSE'`；`61-67` 分支补判 | 0.5d | **P1** |
| 16 | `apps/api/src/core/config/env.schema.ts` | 修改 | 新增 `FIRST_LETTER_MIN_ETA_SECONDS`(180) / `MAX_STAMPS_PER_LETTER`(3) / `ETA_FLOOR_SECONDS`(180) | 0.5d | **P0** |
| 17 | `apps/api/prisma/seed.ts` + `packages/shared-types/src/dev-fixtures.ts` | 修改 | 种子补 `firstSentAt/sentCount`；加一组「第 3 封信 + 3 张邮票」的 fixture 便于演示 | 0.5d | **P1** |
| 18 | 测试（见 §4） | 修改/新增 | 16 个存量用例修订 + 约 12 个新用例 | 2.5d | **P0** |
| 19 | `tests/e2e/run-e2e.mjs` | 修改 | 3 处硬断言（`156/158/159`）+ 新增首信/邮票场景 | 1d | **P1** |
| 20 | 前端「邮票资产」页 / dev 发券接口 | 新增 | 本轮可只做 `POST /dev/stamps/grant` 保 QA | 1d | **P2** |

**P0 小计：10 项，约 11.5 人日；P1：6 项，约 4 人日；P2：1 项，约 1 人日。去重与联调折减后总区间 12~16 人日。**

---

## 4. 回归影响面清单

### 4.1 会被打破的存量用例（16 个 + e2e 3 处）

| # | 文件 | 行号 / 用例名 | 为何破 | 修法 |
|---|---|---|---|---|
| 1 | `apps/api/src/modules/letter/__tests__/letter-eta.service.spec.ts` | `23` `'ACQUAINTED + 跨省：24h + 6h = 30h，formulaText 精确'` | `totalHours` 从 30 → `30 * factor`；`formulaText` 变 v2 格式 | 拆成 v1/v2 两套 describe；v1 保持原断言 |
| 2 | 同上 | `38` `'FAMILIAR（熟悉）：12h 基础'` | 同上 | 同上 |
| 3 | 同上 | `46` `'信封类型不参与…'` | `Object.keys()` 多了 `countFactor` 等 | 断言改为 `not.toContain('envelopeType')` 保留即可，但 `toEqual` 需补字段 |
| 4 | 同上 | `54` `'压缩：hourScale=3600 → 30h 压为 30s…'` | `totalSeconds` 受系数影响 | v1 用例保留，v2 另写 |
| 5 | 同上 | `62` `'压缩：hourScale=86400 → 30h 压为 1s'` | 若 `FLOOR_SECONDS=180` 则不再 1s | **必破**：改为 `Math.max(FLOOR_SECONDS, ...)` 断言 |
| 6 | 同上 | `102` `'距离三档小时数'` | 系数乘上去 | v1 专用 |
| 7 | 同上 | `108` `'距离未知取 6h 且 explainLines 标注'` | `explainLines` 多行 | 改 `toContain` |
| 8 | `apps/api/src/modules/letter/__tests__/letter.controller.e2e-spec.ts` | `119-128` `'seal：formulaText === "初识 24h + 跨省 6h = 30h"'` | 硬编码文案 | 改为从 `ETA_RULE_VERSION_V2` 计算期望值或断言结构 |
| 9 | 同上 | `135` `'信封类型不参与 ETA：三项完全一致'` | 结构变化 | 断言字段集调整 |
| 10 | `apps/api/src/modules/letter/__tests__/letter-state-machine.spec.ts` | `35` `#6 SENT→DELIVERED (ADVANCE)` | 分支保留但需确认 v2 下 `etaAt` 判定仍成立 | 一般不破；若改 `isRecallable` 慎检 |
| 11 | `apps/api/src/modules/delivery/__tests__/delivery.service.spec.ts` | `46` `'同一 job 连续推进多次：终态一致，delivery 事件各 1 条'` | 首信同跳后 `delivery.transit` 条数从 1 → 0 | **必破**：按「零延迟则无 transit 事件」重写 |
| 12 | 同上 | `93` `'停止 poller，到期后仅靠 compensateOnce 送达'` | 同上（若 ETA 被压到 0） | 同上 |
| 13 | 同上 | `137` `'撤回 vs 投递竞态压测'` | 首信 N 秒内可撤回 → 用例需精确控制时钟 | 用 `ClockService.setOffset` |
| 14 | `apps/api/src/modules/letter/__tests__/qa-recall-boundary.spec.ts` | `90/103/162` Q-REC-01/02/03 | `sealAndSend()` 产生了首信（n=1）→ 走首信分支后 `etaAt` 可能 < W，改变边界语义 | **必破**：测试前置需把关系 `sentCount` 置 ≥1，或把 `FIRST_LETTER_MIN_ETA_SECONDS` 设为 `> W` |
| 15 | 同上 | `196` `Q-REC-05 '已送达但未拆阅撤回…送达即关窗'` | 语义更早触发 | 需显式构造 |
| 16 | `apps/web/src/components/EtaBreakdown/__tests__/EtaBreakdown.test.tsx` | `23` `'原样展示服务端 formulaText，不重算'` + `28` `'展示基础/距离/合计三项拆解'` | `EtaBreakdownDto`（`api-contracts.ts:36-45`）新增字段；DOM 从 3 行变 6 行 → `rows.textContent` 断言含 `'30 小时'` 仍可通过，但 `BREAKDOWN` fixture（`11-20`）缺新必填字段会 **TS 编译失败** | fixture 补字段（设为可选则不必） |

**e2e 脚本**：`tests/e2e/run-e2e.mjs:156`（`formulaText` 硬编码）、`:158`（`baseHours===24`）、`:159`（`distanceHours===6`）—— 3 处必改。

### 4.2 前端需改的位置

| 文件 | 位置 | 改什么 |
|---|---|---|
| `apps/web/src/components/EtaBreakdown/EtaBreakdown.tsx` | `42-61`（`<dl>` 三行）、`78-84`（fallback 文案） | 增「通信次数系数 / 认识时长系数 / 邮票系数」三行；首信分支显示「第一封信 · 几乎立刻送达」 |
| `apps/web/src/pages/seal/SealPage.tsx` | `37-54`（state）、`70-82`（send mutation）、`148-155`（EtaBreakdown 渲染） | 贴邮票选择器 + 把 `stampCount` 放进 `sendMutation` body；展示「送达后不可撤回」提示 |
| `apps/web/src/pages/letter-detail/LetterDetailPage.tsx` | `63-67`（`useCountdown(letter?.recallDeadlineAt)`） | 应改为传 `min(recallDeadlineAt, etaAt)`，或直接用 `permissions.recallCountdownSeconds`（`permissions.ts:77`）；当前**存在偏差**：它比服务端口径宽松（未取 min） |
| `apps/web/src/components/RecallButton/RecallButton.tsx` | `26-30`（`REASON_TEXT`）、`54` | 新增 `ETA_CLOSE` 文案 |
| `apps/web/src/features/delivery/useCountdown.ts` | — | **无需改**【已有】，只改调用方传参 |
| `apps/web/src/components/LetterCard/LetterCard.tsx` | `42-43` | 首信 ETA 极短时文案「预计 X 抵达」会显得怪，建议「已送达」优先（副作用，P2） |

---

## 5. 工作量汇总

| 分级 | 内容 | 人日 |
|---|---|---|
| **P0**（不做则规则不可上线） | schema+migration(1d)、ETA v2 纯函数(1.5d)、DTO(0.5d)、EtaService(1.5d)、send 事务(2d)、StampService(1d)、delivery 同跳(1d)、env(0.5d)、前端 EtaBreakdown(1.5d)、SealPage 邮票(1.5d)、测试修订与新增(2.5d) | **约 14.5d** → 并行折减 **7~8d** |
| **P1**（体验/一致性） | recall 口径对齐(0.5d)、mapper(0.5d)、RecallButton(0.5d)、permissions(0.5d)、seed/fixture(0.5d)、e2e(1d) | **约 3.5d** |
| **P2**（运营能力） | 邮票资产页 / dev 发券(1d)、LetterCard 文案(0.5d) | **约 1.5d** |
| **合计** | | **12 ~ 16 人日**（含联调与回归） |

---

## 6. 关键实现顺序（建议）

```mermaid
graph LR
  A["P0-1 schema+migration<br/>+历史回填"] --> B["P0-2 ETA v2 纯函数<br/>packages/shared-types"]
  A --> C["P0-3 StampService<br/>原子扣减"]
  B --> D["P0-4 EtaService<br/>路由 v1/v2"]
  A --> D
  D --> E["P0-5 send 事务<br/>写关系计数+邮票+版本"]
  C --> E
  E --> F["P0-6 delivery 同跳<br/>零延迟分支生效"]
  B --> G["P0-7 前端 EtaBreakdown<br/>+ SealPage 邮票"]
  F --> H["P1 回归修订<br/>16 用例 + e2e"]
  G --> H
  H --> I["P1 recall 口径对齐<br/>+ RecallButton 文案"]
```

---

## 7. 待产品确认的技术前置（阻塞项）

| # | 问题 | 技术影响 | 建议默认值 |
|---|---|---|---|
| 1 | **n 的口径**：寄出数（`sentCount`，含撤回）还是送达数（`acceptedCount`，不含撤回）？ | 决定用哪一列，以及撤回时是否 `decrement` | 用 `sentCount`（寄出即计入，避免「撤回刷 ETA」—— 若用 accepted，用户可「寄一封撤回一封」反复刷高 n） |
| 2 | **d 的起算点**：关系建立时刻？还是本关系**首封信寄出**时刻？ | 若是「关系建立」，需新建 `relationships.createdAt` 的业务语义（当前只有 seed 时间，不可用） | 用 `firstSentAt`（首封信寄出），语义可解释、可回填 |
| 3 | 回信是否计入 n？是否为「往返数」（一问一答算 2）？ | 若计入，`send` 时需区分新信/回信但**都累加**；若为往返数则 n = 总信数 | 计入，按「总信数」 |
| 4 | **首信最小延迟 N 秒**（方案 A 的 N） | 直接决定首信能否撤回 | `180s`（环境变量 `FIRST_LETTER_MIN_ETA_SECONDS`，可配） |
| 5 | 邮票可叠张数上限，以及每张的系数 | 决定 `MAX_STAMPS_PER_LETTER` 与 `computeStampFactor` 曲线 | 上限 3 张，`h(s) = 1 - 0.25s`（下界 0.25） |
| 6 | 系数下界 `FLOOR` | 若允许 → 0，会重新引入「0 秒竞态 + 不可撤回」 | `0.15`，且 `totalSeconds >= ETA_FLOOR_SECONDS(180)` |
| 7 | seal 后关系升级，该信是否应按新 n 重算？ | 影响「seal 时快照」裁决 | **不重算**（保持快照不可追溯），但需产品确认并写入文案 |
| 8 | 撤回时邮票是否退还？ | 决定是否要 `RECALL_REFUND` 流水 | 退还（按 `stampAppliedCount` 原路退回） |
| 9 | 「首信」是**关系维度**还是**用户维度**（用户的第一封信 vs 与某人的第一封信） | 决定 `firstSentAt` 建在 `relationships` 还是 `users` | 关系维度（与「越熟越快」的模型同源） |

---

## 附录 · 证据索引（速查）

| 主题 | 文件:行号 |
|---|---|
| ETA 纯函数与版本 | `packages/shared-types/src/eta.ts:10`、`106-175` |
| 距离来源（非 IP） | `eta.ts:86-95`、`140-143`；`schema.prisma:16-17`；`letter-eta.service.ts:79-83` |
| 压缩时钟 | `eta.ts:147`；`env.schema.ts:46` |
| 快照不重算 | `letter.service.ts:615-616`、`633` |
| seal 写快照 | `letter.service.ts:437-439` |
| 投递只读快照 | `delivery.service.ts:203` |
| 零延迟压缩（死代码） | `letter-state-machine.ts:167-173` vs `delivery.service.ts:169-200` |
| 撤回判据顺序 | `letter.service.ts:848-858`、`letter-state-machine.ts:146-153` |
| 撤回窗口 `<=` | `letter.service.ts:756`、`recall.ts:37` |
| 生效撤回截止 min | `recall.ts:22-24`、`41-50` |
| 权限同源 | `letter-permissions.service.ts:34`、`permissions.ts:47-54`、`77` |
| `letter_count` 是死字段 | `schema.prisma:38`；仅 `seed.ts:55-56` 写入 |
| 关系从不被业务创建 | `apps/api/src` 中 `relationship.create\|upsert` **0 命中**；仅 `letter-eta.service.ts:58` 读取 |
| 条件 updateMany 风格 | `delivery-job.repo.ts:77-83`、`100-106`；`letter.service.ts:620-629`、`764-772` |
