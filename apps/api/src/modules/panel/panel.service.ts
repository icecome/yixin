/**
 * PanelService：桌面面板项的增删改查、重排与布局偏好。
 *
 * 两条不变量贯穿全文件：
 * 1. 所有查询都带 `ownerId: user.id` 条件，绝不先查再在内存里比对所有者 ——
 *    后者漏一处就是一个越权读。
 * 2. 内置应用（`kind === 'builtin'`）不可删除、不可改标题与目标，只能改位置与可见性。
 *    内置应用的行由用户首次访问时按注册表落库，它们是产品的固定骨架，不是用户数据。
 */
import { Inject, Injectable } from '@nestjs/common';

import {
  normalizePanelUrl,
  type AuthUser,
  type CreatePanelItemRequest,
  type PanelIconMode,
  type PanelItem,
  type PanelItemKind,
  type PanelItemListResponse,
  type PanelLayout,
  type PanelPlacement,
  type ReorderPanelItemsRequest,
  type UpdatePanelItemRequest,
  type UpdatePanelLayoutRequest,
} from '@chisu/shared-types';
import type { PanelIconAsset, PanelItem as PanelItemRow } from '@prisma/client';

import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { DomainError } from '../../core/errors/domain-error';
import { newId } from '../../core/ids';
import { PrismaService } from '../../core/prisma/prisma.service';
import { RateLimiterService } from '../../core/security/rate-limiter.service';

/** 单个用户的面板项上限。软提示由前端做，硬上限由服务端兜底。 */
const MAX_ITEMS_PER_USER = 500;

/** 创建限流：每分钟 20 次。 */
const CREATE_LIMIT = 20;
const CREATE_WINDOW_MS = 60_000;

/** 图标可访问路径前缀。拼接时与 main.ts 的全局前缀 `api/v1` 保持一致。 */
const ICON_PATH_PREFIX = '/api/v1/panel/icons/';

@Injectable()
export class PanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimiter: RateLimiterService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  /**
   * 列出全部面板项。
   *
   * 只返回库里的行。内置应用不落库：它们的标题、图标与路由由前端注册表
   * （`builtin-apps.ts`）提供，落库会产生两份真值，改一处必漏另一处。
   * 库里的 `kind` 因此实际只有 `link`；`builtin` 分支保留给历史数据与防御性校验。
   */
  async list(user: AuthUser): Promise<PanelItemListResponse> {
    const [rows, total] = await Promise.all([
      this.prisma.panelItem.findMany({
        where: { ownerId: user.id },
        orderBy: [{ placement: 'asc' }, { sort: 'asc' }],
        include: { icon: true },
      }),
      this.prisma.panelItem.count({ where: { ownerId: user.id } }),
    ]);

    return { items: rows.map((row) => this.toPanelItem(row, row.icon)), total };
  }

  /** 创建书签。内置应用不经此入口。 */
  async create(dto: CreatePanelItemRequest, user: AuthUser): Promise<PanelItem> {
    this.rateLimiter.consume(`panel:create:${user.id}`, CREATE_LIMIT, CREATE_WINDOW_MS);

    const target = normalizePanelUrl(dto.target);
    if (target === null) {
      throw new DomainError('PANEL_URL_INVALID');
    }

    const count = await this.prisma.panelItem.count({ where: { ownerId: user.id } });
    if (count >= MAX_ITEMS_PER_USER) {
      throw new DomainError('PANEL_ITEM_LIMIT', {
        details: { limit: MAX_ITEMS_PER_USER, current: count },
      });
    }

    const placement: PanelPlacement = dto.placement ?? 'menu';
    const sort = await this.nextSort(user.id, placement);

    const row = await this.prisma.panelItem.create({
      data: {
        id: newId(),
        ownerId: user.id,
        kind: 'link',
        title: dto.title.trim(),
        target,
        placement,
        sort,
        iconMode: dto.iconMode ?? 'auto',
      },
      include: { icon: true },
    });
    return this.toPanelItem(row, row.icon);
  }

  /**
   * 部分更新。
   *
   * 所有者校验与「不存在」合并成同一个 `NOT_FOUND`：分开报会让攻击者
   * 用 404/403 的差异枚举出别人的项 id。
   */
  async update(id: string, dto: UpdatePanelItemRequest, user: AuthUser): Promise<PanelItem> {
    const current = await this.requireOwned(id, user.id);

    if (current.kind === 'builtin') {
      if (dto.title !== undefined || dto.target !== undefined) {
        throw new DomainError('PANEL_BUILTIN_IMMUTABLE', {
          details: { field: dto.title !== undefined ? 'title' : 'target' },
        });
      }
    }

    let target = current.target;
    if (dto.target !== undefined) {
      const normalized = normalizePanelUrl(dto.target);
      if (normalized === null) {
        throw new DomainError('PANEL_URL_INVALID');
      }
      target = normalized;
    }

    // 换位置时必须重算 sort：沿用旧 sort 会与目标位置已有的项撞序号，
    // 撞了以后排序退化成按 id，用户看到的是随机顺序。
    let sort = current.sort;
    if (dto.placement !== undefined && dto.placement !== current.placement) {
      sort = await this.nextSort(user.id, dto.placement);
    }

    const row = await this.prisma.panelItem.update({
      where: { id: current.id },
      data: {
        title: dto.title === undefined ? undefined : dto.title.trim(),
        target,
        placement: dto.placement,
        hidden: dto.hidden,
        iconMode: dto.iconMode,
        iconId: dto.iconId,
        sort,
      },
      include: { icon: true },
    });
    return this.toPanelItem(row, row.icon);
  }

  /** 删除。内置应用拒绝；用户项按 id + ownerId 双条件删。 */
  async remove(id: string, user: AuthUser): Promise<void> {
    const current = await this.requireOwned(id, user.id);
    if (current.kind === 'builtin') {
      throw new DomainError('PANEL_BUILTIN_IMMUTABLE');
    }
    const result = await this.prisma.panelItem.deleteMany({
      where: { id: current.id, ownerId: user.id },
    });
    if (result.count === 0) {
      throw new DomainError('NOT_FOUND');
    }
  }

  /**
   * 重排：按数组下标重写 sort。
   *
   * 用 `updateMany` 而不是 `update`：前者带 `ownerId` 条件，传入别人的 id 时
   * 只是匹配 0 行，不会越权改写；后者会直接抛 Prisma 的 P2025 且泄露 id 存在性。
   */
  async reorder(dto: ReorderPanelItemsRequest, user: AuthUser): Promise<PanelItemListResponse> {
    await this.prisma.$transaction(
      dto.orderedIds.map((id, index) =>
        this.prisma.panelItem.updateMany({
          where: { id, ownerId: user.id },
          data: { sort: index, placement: dto.placement },
        }),
      ),
    );
    return this.list(user);
  }

  /** 读布局偏好。不存在时落一行默认值，而不是返回 404 —— 新用户没有偏好是常态。 */
  async getLayout(user: AuthUser): Promise<PanelLayout> {
    const row = await this.prisma.panelLayout.upsert({
      where: { ownerId: user.id },
      create: { ownerId: user.id },
      update: {},
    });
    return this.toPanelLayout(row.ownerId, row.view, row.columns, row.updatedAt);
  }

  /** 写布局偏好。`columns: null` 表示恢复自适应，必须与「未传该字段」区分开。 */
  async updateLayout(dto: UpdatePanelLayoutRequest, user: AuthUser): Promise<PanelLayout> {
    const row = await this.prisma.panelLayout.upsert({
      where: { ownerId: user.id },
      create: {
        ownerId: user.id,
        view: dto.view ?? 'desktop',
        columns: dto.columns === undefined ? null : dto.columns,
      },
      update: {
        view: dto.view,
        columns: dto.columns === undefined ? undefined : dto.columns,
      },
    });
    return this.toPanelLayout(row.ownerId, row.view, row.columns, row.updatedAt);
  }

  /** 按 id + ownerId 取行，取不到统一抛 NOT_FOUND。 */
  private async requireOwned(id: string, ownerId: string): Promise<PanelItemRow> {
    const row = await this.prisma.panelItem.findFirst({ where: { id, ownerId } });
    if (row === null) {
      throw new DomainError('NOT_FOUND', { message: '面板项不存在' });
    }
    return row;
  }

  /** 同位置下的下一个序号。空集合从 0 开始。 */
  private async nextSort(ownerId: string, placement: PanelPlacement): Promise<number> {
    const last = await this.prisma.panelItem.findFirst({
      where: { ownerId, placement },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    return last === null ? 0 : last.sort + 1;
  }

  private toPanelItem(row: PanelItemRow, icon: PanelIconAsset | null): PanelItem {
    return {
      id: row.id,
      ownerId: row.ownerId,
      kind: row.kind as PanelItemKind,
      title: row.title,
      target: row.target,
      placement: row.placement as PanelPlacement,
      sort: row.sort,
      iconId: row.iconId,
      iconMode: row.iconMode as PanelIconMode,
      iconUrl: icon === null ? null : `${ICON_PATH_PREFIX}${icon.id}`,
      hidden: row.hidden,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toPanelLayout(
    ownerId: string,
    view: string,
    columns: number | null,
    updatedAt: Date,
  ): PanelLayout {
    return {
      ownerId,
      view: view === 'list' ? 'list' : 'desktop',
      columns,
      updatedAt: updatedAt.toISOString(),
    };
  }
}
