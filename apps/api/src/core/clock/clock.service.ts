/**
 * 唯一时间源。所有业务时间比较必须用 `ClockService.now()`。
 * 测试可通过 `set(offsetMs)` 注入偏移（压缩时钟不需要它，env 已足够，但保留能力）。
 */
import { Injectable } from '@nestjs/common';

@Injectable()
export class ClockService {
  private offsetMs = 0;

  /** 当前时间（唯一入口）。 */
  now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }

  /** 测试辅助：设置时间偏移（毫秒）。 */
  setOffset(offsetMs: number): void {
    this.offsetMs = offsetMs;
  }

  /** 测试辅助：重置偏移。 */
  resetOffset(): void {
    this.offsetMs = 0;
  }
}
