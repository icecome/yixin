/**
 * 开发态用户切换器（生产环境不渲染）。
 * 属于"身份替身"辅助 UI，不属于 F-01~F-03 功能。
 */
import { useQueryClient } from '@tanstack/react-query';

import { useDevUsers } from './use-session';
import { useSessionStore } from './session-store';
import styles from './UserSwitcher.module.css';

/**
 * 顶部用户切换按钮组。
 * @returns 生产环境下返回 null。
 */
export function UserSwitcher() {
  const queryClient = useQueryClient();
  const userId = useSessionStore((state) => state.userId);
  const setUserId = useSessionStore((state) => state.setUserId);
  const usersQuery = useDevUsers();

  if (import.meta.env.PROD) return null;

  const items = (usersQuery.data?.items ?? []).filter((item) => !item.isSystem);

  return (
    <div className={styles.switcher} role="group" aria-label="切换开发态身份">
      <span className={styles.caption}>身份</span>
      {items.map((item) => {
        const active = item.id === userId;
        return (
          <button
            key={item.id}
            type="button"
            className={active ? `${styles.chip} ${styles.active}` : styles.chip}
            aria-pressed={active}
            onClick={() => {
              if (active) return;
              setUserId(item.id);
              queryClient.clear();
            }}
          >
            {item.displayName}
          </button>
        );
      })}
    </div>
  );
}
