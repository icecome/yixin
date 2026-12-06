/**
 * 倒计时 hook（用于撤回窗口 / ETA 倒计时展示）。
 *
 * 严格只用服务端给出的绝对时间（`recallDeadlineAt` / `etaAt`）在本地计时，
 * 不自行推算业务时长，保证与后端判定口径一致。
 */
import { useEffect, useRef, useState } from 'react';

/**
 * 根据绝对截止时间计算剩余秒数，并每 `intervalMs` 刷新一次。
 *
 * @param deadlineIso 截止时间（ISO 字符串）；null 表示无倒计时。
 * @param intervalMs 刷新间隔，默认 1000ms。
 * @param enabled 是否启用（如已经送达则关闭）。
 * @returns 剩余秒数，最小 0。
 */
export function useCountdown(
  deadlineIso: string | null | undefined,
  intervalMs = 1000,
  enabled = true,
): number {
  const compute = (): number => {
    if (deadlineIso === null || deadlineIso === undefined || deadlineIso.length === 0) return 0;
    const diff = new Date(deadlineIso).getTime() - Date.now();
    return Math.max(0, Math.floor(diff / 1000));
  };

  const [remaining, setRemaining] = useState<number>(compute);
  const deadlineRef = useRef<string | null | undefined>(deadlineIso);
  deadlineRef.current = deadlineIso;

  useEffect(() => {
    if (!enabled) {
      setRemaining(0);
      return;
    }
    setRemaining(compute());
    const timer = setInterval(() => {
      setRemaining(compute());
    }, intervalMs);
    return () => clearInterval(timer);
    // compute 依赖 deadlineRef，不需要进依赖数组。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineIso, intervalMs, enabled]);

  return remaining;
}
