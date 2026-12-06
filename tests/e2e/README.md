# e2e（全链路）

```bash
pnpm e2e      # 在仓库根目录执行
```

## 做了什么

1. 用独立库 `apps/api/prisma/e2e.db` 执行 `pnpm e2e:setup`（`prisma db push --force-reset` + `seed`），不触碰 `dev.db`；
2. 自行 spawn 一个 API 子进程（端口 3301），env 使用**压缩时钟**：
   `DEV_ETA_SCALE=3600`（30h → 30s）、`RECALL_WINDOW_MS=8000`（30min → 8s）、
   `DELIVERY_POLL_INTERVAL_MS=250`、`COMPENSATION_INTERVAL_MS=1200`；
3. 跑完整业务链路 + 3 条反例：
   - F-04 建草稿 → PATCH 自动保存 → 重新 GET 还原一致 → 并发 PATCH（1×200 + 1×409 `VERSION_CONFLICT` 带 `details.latest`）
   - F-05 封装（断言 `formulaText === "初识 24h + 跨省 6h = 30h"`）→ 换信封再封装，ETA 文案不变
   - F-06 寄出（`recall_deadline_at = sentAt + 8000`，job 入队）→ 幂等重复寄出 → 撤回成功（RECALLED + 正文回草稿）
   - F-06 第二封走延迟投递（约 30s 送达）→ 送达后撤回 409 `INVALID_STATE_TRANSITION` + `details.reason=DELIVERED`
   - F-07 拆阅两次（`openedAt` 相同、`letter.opened` 仅 1 条）→ 非收信人拆阅 403 → 回信（服务端引用模板）→ 对话串 2 条
   - 反例 3：`dev/letters/:id/expire-recall-window` 后撤回 → 409 `RECALL_WINDOW_EXPIRED`
   - 补偿链路：`dev/delivery/stop` 停掉 poller 后寄出，仍由补偿扫描送达，`delivery.delivered` 恰好 1 条
4. 校验 Web 构建产物：`apps/web/dist/index.html` 含 `#root`，`assets/*.js|*.css` 经本地静态服务器返回 200。

## 注意

- Windows 下脚本用 `pnpm.exe` 与 `proxy: undefined` 直连 `127.0.0.1`，避免系统代理劫持本地请求。
- 本机无浏览器自动化，故 Web 侧以「构建产物 + 静态资源可访问」代替真实浏览器点击。
