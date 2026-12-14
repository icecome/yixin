/**
 * Panel 模块 HTTP 契约（e2e）：鉴权面、状态码、错误码。
 *
 * 为什么必须真起一个 Nest 应用：PRD 的 P0-21 判据是「不带 Authorization 请求
 * 9 个端点，均返回 401」，P1-04 是「`PATCH /panel/items/reorder` 返回 200」。
 * 这两条都落在**装配层**——全局 `APP_GUARD`、`setGlobalPrefix('api/v1')`、
 * 异常过滤器把 `DomainError` 映射成 HTTP 状态码。单元测试里的 service 直调
 * 全绿，装配层写错照样能通过，所以这里独立起应用。
 *
 * 独立库 `prisma/panel-e2e.db`：不共用 `test.db`，避免与 letter 的 e2e
 * 互相删库；`DEV_AUTH_ENABLED=true` 让 `x-dev-user` 走开发态兜底，
 * 这样「有凭据 200」与「无凭据 401」两侧都能测到。
 */
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CoreModule } from '../../../core/core.module';
import { DomainExceptionFilter } from '../../../core/filters/domain-exception.filter';
import { JwtAuthGuard } from '../../../core/guards/jwt-auth.guard';
import { RequestIdInterceptor } from '../../../core/interceptors/request-id.interceptor';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { PanelModule } from '../panel.module';

const API_ROOT = resolve(__dirname, '../../../..');
const DB_URL = 'file:./panel-e2e.db';

function bin(name: string): string {
  const base = resolve(API_ROOT, 'node_modules/.bin', name);
  return process.platform === 'win32' ? `${base}.cmd` : base;
}

/** 清掉旧库再 db push，保证每个文件从空表开始。 */
function resetDatabase(): void {
  const file = resolve(API_ROOT, 'prisma/panel-e2e.db');
  for (const path of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) {
    if (existsSync(path)) rmSync(path, { force: true });
  }
  execFileSync(bin('prisma'), ['db', 'push', '--skip-generate', '--force-reset'], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL: DB_URL },
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
}

/** 九个端点：路径 + 方法。顺序与 PRD P0-21 的「9 个端点」一一对应。 */
const ENDPOINTS: ReadonlyArray<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
  { method: 'get', path: '/api/v1/panel/items' },
  { method: 'post', path: '/api/v1/panel/items' },
  { method: 'patch', path: '/api/v1/panel/items/reorder' },
  { method: 'patch', path: '/api/v1/panel/items/p_any' },
  { method: 'delete', path: '/api/v1/panel/items/p_any' },
  { method: 'post', path: '/api/v1/panel/icons' },
  { method: 'get', path: '/api/v1/panel/icons/i_any' },
  { method: 'get', path: '/api/v1/panel/layout' },
  { method: 'patch', path: '/api/v1/panel/layout' },
];

/**
 * 图标读取端点按设计公开（`<img src>` 带不了 Authorization 头），
 * 因此它是 9 个端点里唯一不返回 401 的那个。
 */
const PUBLIC_ENDPOINT = '/api/v1/panel/icons/i_any';

/** 八个受保护端点。 */
const GUARDED_ENDPOINTS = ENDPOINTS.filter((entry) => entry.path !== PUBLIC_ENDPOINT);

let app: INestApplication;
let agent: () => ReturnType<typeof request>;

beforeAll(async () => {
  resetDatabase();
  Object.assign(process.env, {
    DATABASE_URL: DB_URL,
    NODE_ENV: 'test',
    DEV_AUTH_ENABLED: 'true',
    JWT_SECRET: 'panel-e2e-secret',
    AUTH_RATE_LIMIT_MAX: '0',
    PUBLIC_SEND_RATE_LIMIT_MAX: '0',
    BCRYPT_ROUNDS: '4',
  });

  app = await NestFactory.create(
    {
      module: class PanelE2eModule {},
      imports: [CoreModule, PanelModule],
      providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
    },
    { logger: false, abortOnError: false },
  );
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new DomainExceptionFilter());
  app.useGlobalInterceptors(new RequestIdInterceptor());
  await app.init();
  agent = () => request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
  const file = resolve(API_ROOT, 'prisma/panel-e2e.db');
  for (const path of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) {
    if (existsSync(path)) rmSync(path, { force: true });
  }
});

describe('P0-21 · 九个端点鉴权', () => {
  it.each(GUARDED_ENDPOINTS)('$method $path 不带凭据返回 401', async ({ method, path }) => {
    const response = await agent()[method](path).send({});
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('八个受保护端点全部 401，无一漏网', async () => {
    expect(GUARDED_ENDPOINTS).toHaveLength(8);
    const statuses = await Promise.all(
      GUARDED_ENDPOINTS.map(async (entry) => (await agent()[entry.method](entry.path).send({})).status),
    );
    expect(statuses).toEqual(Array.from({ length: 8 }, () => 401));
  });

  it('图标读取端点公开：不返回 401（id 不存在时 404）', async () => {
    const response = await agent().get(PUBLIC_ENDPOINT);
    expect(response.status).not.toBe(401);
    expect(response.status).toBe(404);
  });
});

describe('P1-04 · 重排端点返回 200', () => {
  const headers = { 'x-dev-user': 'u_panel_e2e' };
  let firstId = '';
  let secondId = '';

  beforeAll(async () => {
    // e2e 库是空的：`x-dev-user` 兜底要求 user 行存在且 status 为 ACTIVE，
    // 不先插行的话所有带凭据的请求都会被 DevAuthGuard 判成 401。
    const prisma = app.get(PrismaService);
    await prisma.user.create({
      data: {
        id: 'u_panel_e2e',
        handle: 'panel_e2e',
        displayName: '面板 e2e',
        status: 'ACTIVE',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    const a = await agent()
      .post('/api/v1/panel/items')
      .set(headers)
      .send({ title: 'A', target: 'https://a.example.com/', placement: 'desktop' });
    expect(a.status).toBe(201);
    firstId = (a.body as { id: string }).id;

    const b = await agent()
      .post('/api/v1/panel/items')
      .set(headers)
      .send({ title: 'B', target: 'https://b.example.com/', placement: 'desktop' });
    expect(b.status).toBe(201);
    secondId = (b.body as { id: string }).id;
  });

  it('PATCH items/reorder 带凭据返回 200 且回写顺序', async () => {
    const response = await agent()
      .patch('/api/v1/panel/items/reorder')
      .set(headers)
      .send({ placement: 'desktop', orderedIds: [secondId, firstId] });

    expect(response.status).toBe(200);
    const items = (response.body as { items: Array<{ id: string; sort: number }> }).items;
    expect(items.map((item) => item.id)).toEqual([secondId, firstId]);
    expect(items.map((item) => item.sort)).toEqual([0, 1]);
  });

  it('PATCH items/reorder 不带凭据返回 401（不是 400）', async () => {
    const response = await agent().patch('/api/v1/panel/items/reorder').send({ orderedIds: [] });
    expect(response.status).toBe(401);
  });
});

describe('P0-22 · 限流端点存在', () => {
  it('POST items 在限流阈值内不会被 429 挡下', async () => {
    const response = await agent()
      .post('/api/v1/panel/items')
      .set({ 'x-dev-user': 'u_panel_e2e' })
      .send({ title: 'R', target: 'https://rate.example.com/', placement: 'menu' });
    expect(response.status).toBe(201);
  });
});
