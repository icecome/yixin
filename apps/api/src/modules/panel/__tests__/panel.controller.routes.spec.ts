/**
 * PanelController 路由契约：端点数量、方法、以及「哪些端点免认证」。
 *
 * 为什么用反射而不是发真实 HTTP：本文件要冻结的是**声明面**——
 * 9 个端点的 HTTP 方法、路径顺序、`@Public()` 标记。真实鉴权链路由
 * e2e（`test-utils/test-app.ts`）覆盖，这里只防「后来加了个端点忘了挂守卫」
 * 与「路由顺序写反导致 `items/reorder` 被当成 id」这两类回归。
 *
 * 路由顺序是硬约束：Nest 按声明顺序匹配，`items/reorder` 必须排在
 * `items/:id` 之前，否则重排请求会打到单条更新上。
 */
import { RequestMethod } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { PUBLIC_KEY } from '../../../core/guards/jwt-auth.guard';
import { PanelController } from '../panel.controller';

interface RouteEntry {
  path: string;
  method: RequestMethod;
  handler: string;
}

/** 反射出控制器上的全部路由，按声明顺序返回。 */
function routesOf(controller: typeof PanelController): RouteEntry[] {
  const proto = controller.prototype as Record<string, unknown>;
  const entries: RouteEntry[] = [];
  for (const handler of Object.getOwnPropertyNames(proto)) {
    if (handler === 'constructor') continue;
    const fn = proto[handler];
    if (typeof fn !== 'function') continue;
    const path = Reflect.getMetadata(PATH_METADATA, fn) as string | undefined;
    const method = Reflect.getMetadata(METHOD_METADATA, fn) as RequestMethod | undefined;
    if (path === undefined || method === undefined) continue;
    entries.push({ path, method, handler });
  }
  return entries;
}

const routes = routesOf(PanelController);

describe('PanelController · 路由表', () => {
  it('共 9 个端点（PRD §4.1 P0-21 的计数基准）', () => {
    expect(routes).toHaveLength(9);
  });

  it('items/reorder 声明在 items/:id 之前', () => {
    const reorderAt = routes.findIndex((route) => route.path === 'items/reorder');
    const itemAt = routes.findIndex((route) => route.path === 'items/:id');
    expect(reorderAt).toBeGreaterThan(-1);
    expect(itemAt).toBeGreaterThan(-1);
    expect(reorderAt).toBeLessThan(itemAt);
  });

  it('重排是 PATCH 而不是 POST（与前端 panel-api 一致，PRD P1-04 写的是 POST）', () => {
    const reorder = routes.find((route) => route.path === 'items/reorder');
    expect(reorder?.method).toBe(RequestMethod.PATCH);
  });

  it('布局读写分别是 GET layout 与 PATCH layout', () => {
    const read = routes.find((route) => route.path === 'layout' && route.method === RequestMethod.GET);
    const write = routes.find((route) => route.path === 'layout' && route.method === RequestMethod.PATCH);
    expect(read).toBeDefined();
    expect(write).toBeDefined();
  });

  it('端点清单与预期逐项相等（防止静默增减）', () => {
    expect(routes.map((route) => `${RequestMethod[route.method]} ${route.path}`)).toEqual([
      'GET items',
      'POST items',
      'PATCH items/reorder',
      'PATCH items/:id',
      'DELETE items/:id',
      'POST icons',
      'GET icons/:id',
      'GET layout',
      'PATCH layout',
    ]);
  });
});

describe('PanelController · 免认证面', () => {
  /** 控制器级 `@Public()` 会作用到所有 handler；这里只看 handler 级。 */
  function isPublic(handler: string): boolean {
    const fn = (PanelController.prototype as Record<string, unknown>)[handler];
    if (typeof fn !== 'function') return false;
    return Reflect.getMetadata(PUBLIC_KEY, fn) === true;
  }

  it('只有 GET icons/:id 标了 @Public（<img src> 带不了 Authorization 头）', () => {
    const publicHandlers = routes.filter((route) => isPublic(route.handler)).map((route) => route.handler);
    expect(publicHandlers).toEqual(['readIcon']);
  });

  it('其余 8 个端点无 @Public，由全局 JwtAuthGuard 拦下', () => {
    const guarded = routes.filter((route) => !isPublic(route.handler));
    expect(guarded).toHaveLength(8);
  });

  it('控制器类上没有 @Public（否则 8 个端点会一起漏掉鉴权）', () => {
    expect(Reflect.getMetadata(PUBLIC_KEY, PanelController)).toBeUndefined();
  });

  it('控制器类上没有方法级 GUARDS 覆盖（鉴权只有 APP_GUARD 一处）', () => {
    // 出现类级 @UseGuards 会让「鉴权只有一处」的口径失效，排查时要看两处。
    expect(Reflect.getMetadata(GUARDS_METADATA, PanelController)).toBeUndefined();
  });
});
