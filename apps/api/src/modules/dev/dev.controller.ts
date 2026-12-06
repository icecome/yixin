/**
 * DevController：仅非 production 注册的辅助接口（模块级 `@Public()`，不参与认证）。
 * /dev/users · /dev/delivery/stop|start · /dev/reset · /dev/letters/:id/force-deliver · /dev/letters/:id/expire-recall-window
 */
import { Body, Controller, Get, Headers, HttpCode, Param, Post } from '@nestjs/common';
import {
  DEV_USERS,
  type DevExpireRecallWindowResponse,
  type DevForceDeliverResponse,
  type DevPollerStateResponse,
  type DevResetResponse,
  type DevUsersResponse,
} from '@chisu/shared-types';
import { ClockService } from '../../core/clock/clock.service';
import { Public } from '../../core/decorators/public.decorator';
import { DomainError } from '../../core/errors/domain-error';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DeliveryService } from '../../modules/delivery/delivery.service';
import { DeliveryPollerService } from '../../modules/delivery/delivery-poller.service';
import { LetterService } from '../../modules/letter/letter.service';

@Public()
@Controller('dev')
export class DevController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly poller: DeliveryPollerService,
    private readonly delivery: DeliveryService,
    private readonly letters: LetterService,
  ) {}

  /** 种子用户列表（无需 x-dev-user）。 */
  @Get('users')
  async users(): Promise<DevUsersResponse> {
    const rows = await this.prisma.user.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    });
    const items = rows.map((row) => ({
      id: row.id,
      handle: row.handle,
      displayName: row.displayName,
      city: row.city,
      country: row.country,
      timezone: row.timezone,
      isSystem: row.isSystem,
    }));
    const itemsOrFallback =
      items.length > 0
        ? items
        : DEV_USERS.map((u) => ({
            id: u.id,
            handle: u.handle,
            displayName: u.displayName,
            city: u.city,
            country: u.country,
            timezone: u.timezone,
            isSystem: u.isSystem,
          }));
    return {
      items: itemsOrFallback,
      authHint: '使用请求头 x-dev-user 指定当前用户（仅开发环境）',
    };
  }

  /** 停止 poller（模拟 worker 挂掉）。 */
  @Post('delivery/stop')
  @HttpCode(200)
  stopPoller(): DevPollerStateResponse {
    this.poller.stop();
    return { poller: 'stopped' };
  }

  /** 恢复 poller。 */
  @Post('delivery/start')
  @HttpCode(200)
  startPoller(): DevPollerStateResponse {
    this.poller.start();
    return { poller: 'running' };
  }

  /** 立即把 runAt / etaAt 改为过去并调一次 advanceDelivery。 */
  @Post('letters/:id/force-deliver')
  @HttpCode(200)
  async forceDeliver(@Param('id') letterId: string): Promise<DevForceDeliverResponse> {
    const now = this.clock.now();
    const job = await this.prisma.deliveryJob.findUnique({ where: { letterId } });
    if (job === null) {
      throw new DomainError('NOT_FOUND', { message: '投递任务不存在' });
    }
    // 同步改写 etaSnapshot.etaAt 与 job.runAt 到过去（否则 advanceDelivery 因未到期停在 IN_TRANSIT）
    await this.delivery.forceDue(letterId, now);
    const advance = await this.delivery.advanceDelivery(letterId);
    return { advanced: advance.action === 'delivered' || advance.action === 'in_transit', action: advance.action };
  }

  /** 把 recallDeadlineAt 回填到 now - 1s。 */
  @Post('letters/:id/expire-recall-window')
  @HttpCode(200)
  async expireRecallWindow(@Param('id') letterId: string): Promise<DevExpireRecallWindowResponse> {
    const deadline = await this.letters.expireRecallWindow(letterId);
    return { recallDeadlineAt: deadline.toISOString() };
  }

  /** 清空并重播种子（需要 x-dev-reset: yes 双重确认）。 */
  @Post('reset')
  @HttpCode(200)
  async reset(@Headers('x-dev-reset') confirmHeader?: string, @Body() _body?: unknown): Promise<DevResetResponse> {
    if (confirmHeader !== 'yes') {
      throw new DomainError('FORBIDDEN', {
        message: '需要 x-dev-reset: yes 双重确认',
        httpStatus: 403,
      });
    }
    await this.prisma.letterEvent.deleteMany({});
    await this.prisma.readReceipt.deleteMany({});
    await this.prisma.letterVersion.deleteMany({});
    await this.prisma.deliveryJob.deleteMany({});
    await this.prisma.letter.deleteMany({});
    await this.prisma.relationship.deleteMany({});
    await this.prisma.user.deleteMany({});
    return { ok: true };
  }
}
