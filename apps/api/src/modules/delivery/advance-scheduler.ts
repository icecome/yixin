/**
 * poller 唤醒口抽象（LetterService 只依赖此接口，避免 Letter ↔ Delivery 循环依赖）。
 */
export interface AdvanceScheduler {
  /** 立即触发一次投递扫描（异步、错误不上抛）。 */
  wake(): Promise<void>;
}

export const ADVANCE_SCHEDULER = Symbol('ADVANCE_SCHEDULER');

/** 空实现：单测 / 未装配 Delivery 时使用。 */
export const NOOP_SCHEDULER: AdvanceScheduler = {
  wake: async (): Promise<void> => undefined,
};
