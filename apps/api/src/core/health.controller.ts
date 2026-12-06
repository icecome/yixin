/**
 * 健康检查控制器（T01 验收：GET /api/v1/health 200）。
 */
import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@chisu/shared-types';
import { ClockService } from '../core/clock/clock.service';
import { Public } from './decorators/public.decorator';

@Controller('health')
export class HealthController {
  constructor(private readonly clock: ClockService) {}

  @Public()
  @Get()
  health(): HealthResponse {
    return { status: 'ok', now: this.clock.now().toISOString() };
  }
}
