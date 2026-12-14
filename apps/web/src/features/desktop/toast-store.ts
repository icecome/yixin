/**
 * 轻提示队列。
 *
 * 只保留当前一条：同时到达的多条提示没有排队价值，后到的直接覆盖前一条，
 * 用户看到的是最后一次操作的结果，与操作顺序一致。
 *
 * `seq` 是「同一条文案再次触发」的判据。没有它，连续两次「已钉到桌面」
 * 会让 Toast 组件拿到相同的 message，effect 依赖不变、计时器不重开，
 * 第二次操作看起来毫无反馈。
 */
import { create } from 'zustand';

export interface ToastState {
  /** 当前要显示的文案，null 表示不显示。 */
  message: string | null;
  /** 单调递增的触发序号，每次 show 都变，供组件重开计时器。 */
  seq: number;
  show: (message: string) => void;
  dismiss: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  seq: 0,
  show: (message: string) => set((state) => ({ message, seq: state.seq + 1 })),
  dismiss: () => set({ message: null }),
}));
