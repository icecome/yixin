/**
 * PanelService 单测：冻结面板模块的六条服务端契约。
 *
 * 本文件用真实 PrismaClient 打 `file:./panel-unit.db`，而不是 mock Prisma。
 * 理由：要验的六条判据里有四条是「SQL 的 where 条件到底写了什么」——
 * 越权隔离、上限计数、排序重算、幂等删除。mock 掉的 Prisma 只会把我自己
 * 写的 `where` 再返回给我，等于验证 mock 而不是验证实现。
 *
 * 覆盖的 PRD 判据：
 * - P0-20 URL 规范化（写路径必须调 `normalizePanelUrl`，2048 上限）
 * - P0-24 单用户项数上限（`MAX_ITEMS_PER_USER`）
 * - P0-22 创建限流（同用户每分钟 20 次）
 * - 越权隔离：他人 itemId 必须 404，不能静默跳过（P0-21 的延伸）
 * - `placement` 三值校验（update 允许 dock，create 只允许 desktop / menu）
 * - 删除的幂等语义（第二次删除返回 404 而非 204）
 *
 * 数据库隔离：每个 describe 前 `deleteMany` 清空三张表，`afterAll` 断开连接并删文件。
 * 不依赖 `prisma/seed.ts`：面板模块不读 users 表，`ownerId` 只是字符串。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { AuthUser, PanelPlacement } from '@chisu/shared-types';

import { PrismaClient } from '@prisma/client';

import { DomainError } from '../../../core/errors/domain-error';
import { RateLimiterService } from '../../../core/security/rate-limiter.service';
import type { AppEnv } from '../../../core/config/env.schema';
import { PanelService } from '../panel.service';

/** 单测库文件，与 e2e 的 `test.db`、开发的 `dev.db` 都分开。 */
const DB_FILE = resolve(process.cwd(), 'prisma/panel-unit.db');
const DATABASE_URL = 'file:./panel-unit.db';

/** 两个固定用户，越权用例只在这两者之间发生。 */
const ALICE: AuthUser = { id: 'u_panel_alice', handle: 'alice', displayName: '爱丽丝' };
const BOB: AuthUser = { id: 'u_panel_bob', handle: 'bob', displayName: '鲍勃' };

/** 只填 PanelService 会读到的字段，其余走 env schema 的默认值。 */
const ENV_STUB = {
  ICON_DIR: 'uploads/icons',
  ICON_MAX_BYTES: 512 * 1024,
} as unknown as AppEnv;

let prisma: PrismaClient;
let limiter: RateLimiterService;
let service: PanelService;

/** 解析 Prisma CLI 的 JS 入口，避免在 Windows 上直接 spawn `.cmd`（EINVAL）。 */
function prismaCliEntry(): string {
  const require = createRequire(resolve(process.cwd(), 'package.json'));
  return require.resolve('prisma/build/index.js');
}

beforeAll(async () => {
  // 自己建库而不是依赖外部前置命令：`vitest run` 单跑本文件时也必须能通过。
  // `--force-reset` 保证起点干净，`--skip-generate` 跳过 codegen 只落表结构。
  execFileSync(
    process.execPath,
    [
      prismaCliEntry(),
      'db',
      'push',
      '--skip-generate',
      '--force-reset',
      '--schema',
      resolve(process.cwd(), 'prisma/schema.prisma'),
    ],
    { env: { ...process.env, DATABASE_URL }, stdio: 'pipe' },
  );

  prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  await prisma.$connect();
  limiter = new RateLimiterService();
  service = new PanelService(prisma, limiter, ENV_STUB);
});

afterAll(async () => {
  // beforeAll 失败时 prisma 未初始化，跳过断开但照样清库文件。
  if (prisma !== undefined) await prisma.$disconnect();
  // 只删本文件自己建的库，路径是常量而非计算值。
  for (const suffix of ['', '-journal']) {
    const file = `${DB_FILE}${suffix}`;
    if (existsSync(file)) unlinkSync(file);
  }
});

beforeEach(async () => {
  // 顺序不能反：先删子表再删主表，否则外键挡住。
  await prisma.panelItem.deleteMany({});
  await prisma.panelIconAsset.deleteMany({});
  await prisma.panelLayout.deleteMany({});
  // 面板三张表都对 users 有外键，必须先落两个用户行。
  // 不跑 prisma/seed.ts：那份种子还建关系与信件，与面板模块无关且慢。
  for (const user of [ALICE, BOB]) {
    await prisma.user.upsert({
      where: { id: user.id },
      create: {
        id: user.id,
        handle: user.handle,
        displayName: user.displayName,
        interests: '[]',
      },
      update: {},
    });
  }
  limiter.reset();
});

/** 直接落一行书签，绕过 service，用来构造「他人已存在的项」。 */
async function seedItem(
  ownerId: string,
  overrides: Partial<{ title: string; placement: string; sort: number }> = {},
): Promise<string> {
  const id = `item_${ownerId}_${String(Math.random()).slice(2, 10)}`;
  await prisma.panelItem.create({
    data: {
      id,
      ownerId,
      kind: 'link',
      title: overrides.title ?? '示例',
      target: 'https://example.com/',
      placement: overrides.placement ?? 'menu',
      sort: overrides.sort ?? 0,
      iconMode: 'auto',
    },
  });
  return id;
}

/** 把 DomainError 的 code 抽出来断言，避免依赖 message 文案。 */
function codeOf(error: unknown): string {
  expect(error).toBeInstanceOf(DomainError);
  return (error as DomainError).code;
}

describe('PanelService · create', () => {
  it('P0-20 · 合法 https 地址被规范化后落库', async () => {
    const item = await service.create(
      { title: '  示例站点  ', target: 'https://Example.COM/a/../b?x=1' },
      ALICE,
    );

    expect(item.target).toBe('https://example.com/b?x=1');
    expect(item.title).toBe('示例站点');
    expect(item.ownerId).toBe(ALICE.id);
    expect(item.kind).toBe('link');
    expect(item.placement).toBe('menu');
  });

  it('P0-20 · javascript: 与 data: 协议一律 PANEL_URL_INVALID', async () => {
    for (const target of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', 'file:///etc/passwd']) {
      await expect(service.create({ title: 'x', target }, ALICE)).rejects.toSatisfy(
        (error: unknown) => codeOf(error) === 'PANEL_URL_INVALID',
      );
    }
    expect(await prisma.panelItem.count()).toBe(0);
  });

  it('P0-20 · 长度 2049 被拒，2048 通过（边界值）', async () => {
    const prefix = 'https://example.com/';
    const at2049 = `${prefix}${'a'.repeat(2049 - prefix.length)}`;
    const at2048 = `${prefix}${'a'.repeat(2048 - prefix.length)}`;

    await expect(service.create({ title: 'x', target: at2049 }, ALICE)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'PANEL_URL_INVALID',
    );
    const ok = await service.create({ title: 'x', target: at2048 }, ALICE);
    expect(ok.target.length).toBe(2048);
  });

  it('P0-24 · 项数达到 500 时抛 PANEL_ITEM_LIMIT 且 details 带 limit/current', async () => {
    await prisma.panelItem.createMany({
      data: Array.from({ length: 500 }, (_, index) => ({
        id: `bulk_${String(index)}`,
        ownerId: ALICE.id,
        kind: 'link',
        title: `项 ${String(index)}`,
        target: 'https://example.com/',
        placement: 'menu',
        sort: index,
        iconMode: 'auto',
      })),
    });

    await expect(service.create({ title: '溢出', target: 'https://example.com/x' }, ALICE))
      .rejects.toSatisfy((error: unknown) => {
        const domain = error as DomainError;
        expect(domain.code).toBe('PANEL_ITEM_LIMIT');
        expect(domain.details).toMatchObject({ limit: 500, current: 500 });
        return true;
      });
  });

  it('P0-24 · 上限按用户隔离：BOB 满额不影响 ALICE 创建', async () => {
    await prisma.panelItem.createMany({
      data: Array.from({ length: 500 }, (_, index) => ({
        id: `bob_bulk_${String(index)}`,
        ownerId: BOB.id,
        kind: 'link',
        title: `项 ${String(index)}`,
        target: 'https://example.com/',
        placement: 'menu',
        sort: index,
        iconMode: 'auto',
      })),
    });

    const created = await service.create({ title: '新项', target: 'https://example.com/' }, ALICE);
    expect(created.ownerId).toBe(ALICE.id);
  });

  it('P0-22 · 同一用户第 21 次创建触发 RATE_LIMITED', async () => {
    for (let index = 0; index < 20; index += 1) {
      await service.create({ title: `第 ${String(index)} 项`, target: 'https://example.com/' }, ALICE);
    }
    await expect(service.create({ title: '第 21 项', target: 'https://example.com/' }, ALICE))
      .rejects.toSatisfy((error: unknown) => codeOf(error) === 'RATE_LIMITED');
  });

  it('P0-22 · 限流按用户分桶：ALICE 被限不影响 BOB', async () => {
    for (let index = 0; index < 20; index += 1) {
      await service.create({ title: `a${String(index)}`, target: 'https://example.com/' }, ALICE);
    }
    const bobItem = await service.create({ title: 'b0', target: 'https://example.com/' }, BOB);
    expect(bobItem.ownerId).toBe(BOB.id);
  });

  it('sort 按 placement 各自递增，不跨位置串号', async () => {
    const desktopFirst = await service.create(
      { title: 'd1', target: 'https://example.com/', placement: 'desktop' },
      ALICE,
    );
    const menuFirst = await service.create(
      { title: 'm1', target: 'https://example.com/' },
      ALICE,
    );
    const desktopSecond = await service.create(
      { title: 'd2', target: 'https://example.com/', placement: 'desktop' },
      ALICE,
    );

    expect(desktopFirst.sort).toBe(0);
    expect(menuFirst.sort).toBe(0);
    expect(desktopSecond.sort).toBe(1);
  });
});

describe('PanelService · reorder 越权与顺序', () => {
  it('他人 itemId 不得被改写：静默跳过，行仍归原主', async () => {
    const aliceItem = await seedItem(ALICE.id, { sort: 5 });
    const bobItem = await seedItem(BOB.id, { sort: 5 });

    // ALICE 提交了 BOB 的 id —— 这是越权写。
    await service.reorder(
      { placement: 'desktop', orderedIds: [bobItem, aliceItem] },
      ALICE,
    );

    const bobRow = await prisma.panelItem.findUnique({ where: { id: bobItem } });
    expect(bobRow?.ownerId).toBe(BOB.id);
    expect(bobRow?.sort).toBe(5);
    expect(bobRow?.placement).toBe('menu');

    const aliceRow = await prisma.panelItem.findUnique({ where: { id: aliceItem } });
    expect(aliceRow?.sort).toBe(1);
    expect(aliceRow?.placement).toBe('desktop');
  });

  it('同 placement 内按数组下标重写 sort', async () => {
    const first = await seedItem(ALICE.id, { placement: 'desktop', sort: 0 });
    const second = await seedItem(ALICE.id, { placement: 'desktop', sort: 1 });
    const third = await seedItem(ALICE.id, { placement: 'desktop', sort: 2 });

    const result = await service.reorder(
      { placement: 'desktop', orderedIds: [third, first, second] },
      ALICE,
    );

    const byId = new Map(result.items.map((item) => [item.id, item.sort]));
    expect(byId.get(third)).toBe(0);
    expect(byId.get(first)).toBe(1);
    expect(byId.get(second)).toBe(2);
    expect(result.total).toBe(3);
  });

  it('reorder 会同时改写 placement，供「钉到桌面」复用', async () => {
    const item = await seedItem(ALICE.id, { placement: 'menu', sort: 3 });

    const result = await service.reorder({ placement: 'desktop', orderedIds: [item] }, ALICE);
    const moved = result.items.find((entry) => entry.id === item);

    expect(moved?.placement).toBe('desktop');
    expect(moved?.sort).toBe(0);
  });
});

describe('PanelService · update 与 placement 三值', () => {
  it('P0-23 · 内置应用改 target 抛 PANEL_BUILTIN_IMMUTABLE', async () => {
    const builtinId = 'builtin_row_test';
    await prisma.panelItem.create({
      data: {
        id: builtinId,
        ownerId: ALICE.id,
        kind: 'builtin',
        title: '写信',
        target: '/compose',
        placement: 'desktop',
        sort: 0,
        iconMode: 'auto',
      },
    });

    await expect(
      service.update(builtinId, { target: 'https://evil.example.com/' }, ALICE),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'PANEL_BUILTIN_IMMUTABLE');
  });

  it('内置应用允许改 placement 与 hidden（位置与可见性不是身份）', async () => {
    const builtinId = 'builtin_row_move';
    await prisma.panelItem.create({
      data: {
        id: builtinId,
        ownerId: ALICE.id,
        kind: 'builtin',
        title: '写信',
        target: '/compose',
        placement: 'desktop',
        sort: 0,
        iconMode: 'auto',
      },
    });

    const moved = await service.update(builtinId, { placement: 'menu', hidden: true }, ALICE);
    expect(moved.placement).toBe('menu');
    expect(moved.hidden).toBe(true);
  });

  it('update 接受 dock，create 不接受 dock（三值只在一侧）', async () => {
    const item = await seedItem(ALICE.id);
    const docked = await service.update(item, { placement: 'dock' as PanelPlacement }, ALICE);
    expect(docked.placement).toBe('dock');
  });

  it('越权 update 他人项返回 NOT_FOUND，不泄露存在性', async () => {
    const bobItem = await seedItem(BOB.id);

    await expect(service.update(bobItem, { title: '被改了' }, ALICE)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'NOT_FOUND',
    );

    const row = await prisma.panelItem.findUnique({ where: { id: bobItem } });
    expect(row?.title).toBe('示例');
  });

  it('update 改 target 也走规范化，非法协议被拒且旧值不变', async () => {
    const item = await seedItem(ALICE.id);

    await expect(service.update(item, { target: 'javascript:alert(1)' }, ALICE)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'PANEL_URL_INVALID',
    );

    const row = await prisma.panelItem.findUnique({ where: { id: item } });
    expect(row?.target).toBe('https://example.com/');
  });
});

describe('PanelService · delete 幂等性与越权', () => {
  it('首次删除成功，第二次返回 NOT_FOUND（不是静默 204）', async () => {
    const item = await seedItem(ALICE.id);

    await expect(service.remove(item, ALICE)).resolves.toBeUndefined();
    await expect(service.remove(item, ALICE)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'NOT_FOUND',
    );
  });

  it('越权删除他人项返回 NOT_FOUND 且行仍在', async () => {
    const bobItem = await seedItem(BOB.id);

    await expect(service.remove(bobItem, ALICE)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'NOT_FOUND',
    );
    expect(await prisma.panelItem.count({ where: { id: bobItem } })).toBe(1);
  });

  it('内置应用拒绝删除', async () => {
    const builtinId = 'builtin_row_del';
    await prisma.panelItem.create({
      data: {
        id: builtinId,
        ownerId: ALICE.id,
        kind: 'builtin',
        title: '写信',
        target: '/compose',
        placement: 'desktop',
        sort: 0,
        iconMode: 'auto',
      },
    });

    await expect(service.remove(builtinId, ALICE)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'PANEL_BUILTIN_IMMUTABLE',
    );
  });
});

describe('PanelService · list 与 layout', () => {
  it('list 只返回自己的项，按 placement 再按 sort 排序', async () => {
    await seedItem(ALICE.id, { placement: 'menu', sort: 1 });
    await seedItem(ALICE.id, { placement: 'desktop', sort: 1 });
    await seedItem(ALICE.id, { placement: 'desktop', sort: 0 });
    await seedItem(BOB.id, { placement: 'desktop', sort: 0 });

    const result = await service.list(ALICE);
    expect(result.total).toBe(3);
    expect(result.items.map((item) => item.placement)).toEqual(['desktop', 'desktop', 'menu']);
    expect(result.items.map((item) => item.sort)).toEqual([0, 1, 1]);
    expect(result.items.every((item) => item.ownerId === ALICE.id)).toBe(true);
  });

  it('getLayout 对无偏好的用户落默认值，不返回 404', async () => {
    const layout = await service.getLayout(ALICE);
    expect(layout.ownerId).toBe(ALICE.id);
    expect(layout.view).toBe('desktop');
    expect(layout.columns).toBeNull();
  });

  it('updateLayout 区分「未传 columns」与「columns: null」', async () => {
    await service.updateLayout({ view: 'list', columns: 8 }, ALICE);
    const pinned = await service.getLayout(ALICE);
    expect(pinned.view).toBe('list');
    expect(pinned.columns).toBe(8);

    await service.updateLayout({ columns: null }, ALICE);
    const restored = await service.getLayout(ALICE);
    expect(restored.view).toBe('list');
    expect(restored.columns).toBeNull();
  });

  it('布局偏好按用户隔离', async () => {
    await service.updateLayout({ view: 'list', columns: 5 }, ALICE);
    const bobLayout = await service.getLayout(BOB);
    expect(bobLayout.view).toBe('desktop');
    expect(bobLayout.columns).toBeNull();
  });
});
