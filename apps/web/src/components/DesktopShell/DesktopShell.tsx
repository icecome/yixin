/**
 * DesktopShell：桌面壳骨架。
 *
 * 结构（见 `docs/05-desktop/03-视觉规范.md` §2）：
 * ```
 * .shell      锁死一屏，不滚动
 *   .wallpaper    壁纸层（第一版用渐变占位，待设计提供照片）
 *   .wallpaperMask 暗色遮罩层（只在暗色主题下可见）
 *   .rail       左竖栏（玻璃材质：品牌标 + 系统图标 + 底部账号）
 *   .stage      桌面舞台，内部不滚动
 *     DesktopGrid  自适应列数图标网格
 *   .status     右上状态浮层（玻璃材质，数据来自 GET /letters）
 *   LaunchMenu  启动菜单弹层（打开时挂载）
 *   ContextMenu 右键菜单（有锚点时挂载）
 *   ConfirmDialog / Toast  写操作的确认与结果反馈
 * ```
 *
 * 登录态不在这里判断：图标清单由 `useDesktopItems` 一次性给出，
 * 访客不该看到的应用根本不会进入 DOM。本组件只负责布局与交互接线。
 *
 * 弹层状态放 zustand（`menuOpen`）而不是组件 state：启动菜单的开合
 * 还要被竖栏入口与将来的快捷键共用，组件内 state 传不出去。
 *
 * 写操作全部走 `panel-api` 的 mutation：它们已带乐观更新与失败回滚，
 * 本组件只决定「调哪个」与「调完提示什么」，不在本地维护第二份列表。
 */
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { normalizePanelUrl, type UpdatePanelItemRequest } from '@chisu/shared-types';

import { RouteFallback } from '../RouteFallback/RouteFallback';

import { readErrorMessage } from '../../lib/http';
import { useDeletePanelItem, useReorderPanelItems, useUpdatePanelItem } from '../../features/desktop/panel-api';
import { useDesktopStore } from '../../features/desktop/desktop-store';
import { useToastStore } from '../../features/desktop/toast-store';
import { useDesktopItems, type DesktopItem } from '../../features/desktop/use-desktop-items';
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog';
import { Toast } from '../Toast/Toast';
import { ContextMenu, type ContextMenuTarget } from './ContextMenu';
import { DesktopGrid } from './DesktopGrid';
import { DesktopStatus } from './DesktopStatus';
import { LaunchMenu } from './LaunchMenu';
import { useWindowStore } from '../../features/desktop/window-store';
import { activeAppForPath, windowForPath } from '../../features/desktop/window-route';
import { WindowLayer } from './WindowLayer';
import { WindowRouteOutlet } from './WindowRouteOutlet';
import styles from './DesktopShell.module.css';

/** 三条操作提示的文案逐字固定（PRD P1-08），不在这里改写措辞。 */
const TOAST_UNPIN = '已移到启动菜单，仍可在启动菜单找到';
const TOAST_PIN = '已钉到桌面';
const TOAST_DELETE = '已删除，不可恢复';

/** 链接非法时的提示。渲染路径与写入路径共用同一句，用户看到的原因必须一致。 */
const TOAST_URL_INVALID = '这个链接地址无效';

/** 行内编辑的对象：同一套输入框机制，按 `field` 决定改标题还是改链接。 */
interface EditingTarget {
  id: string;
  field: 'title' | 'target';
}

/**
 * 桌面壳。
 *
 * 本组件不判断登录态：应用清单、竖栏入口与右上角状态浮层
 * 全部读 `useDesktopItems` 的结果，登录判定只有那一处。
 */
export function DesktopShell() {
  const navigate = useNavigate();
  const items = useDesktopItems();

  const windowMap = useWindowStore((state) => state.windows);
  const activeWindowId = useWindowStore((state) => state.activeId);

  const menuOpen = useDesktopStore((state) => state.menuOpen);
  const setLastLaunch = useDesktopStore((state) => state.setLastLaunch);
  const resetTransient = useDesktopStore((state) => state.resetTransient);
  const toggleMenu = useDesktopStore((state) => state.toggleMenu);
  const closeMenu = useDesktopStore((state) => state.closeMenu);

  const showToast = useToastStore((state) => state.show);

  const updateItem = useUpdatePanelItem();
  const deleteItem = useDeletePanelItem();
  const reorderItems = useReorderPanelItems();

  const [contextTarget, setContextTarget] = useState<ContextMenuTarget | null>(null);
  const [editing, setEditing] = useState<EditingTarget | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DesktopItem | null>(null);

  /**
   * 启动一项。
   *
   * 内置应用的 `target` 是站内路由，交给 `navigate`；用户书签是外链，
   * 必须交给浏览器新开页 —— `navigate('https://…')` 在 react-router 里
   * 被当成站内路径拼成 `/https://…`，真实浏览器里直接 404。
   *
   * 判定不用字符串前缀：`normalizePanelUrl` 是渲染路径的校验点（PRD P0-20），
   * 它同时完成协议白名单与 `javascript:` 拦截，前缀判断会漏掉大小写与前导空白。
   */
  const handleActivate = useCallback(
    (item: DesktopItem): void => {
      setLastLaunch(item.id);
      if (item.builtin) {
        /*
         * 内置应用：先把用户意图落到窗口上，再考虑路由。
         *
         * 为什么不能只 navigate：窗口最小化后 URL 仍是该应用（例如 /compose），
         * 再次 navigate 到同一路径不会触发路由变化，窗口永远不会回来 ——
         * 这正是「最小化之后就消失了」的成因。
         * 因此窗口已存在时只做「取消最小化 + 置顶」，路由只负责首次打开；
         * 判断依据是窗口是否已存在，而不是当前 URL 落在哪个应用上。
         */
        const route = windowForPath(item.target);
        if (route !== null && useWindowStore.getState().windows[route.id] !== undefined) {
          useWindowStore.getState().minimize(route.id, false);
          useWindowStore.getState().activate(route.id);
          return;
        }
        navigate(item.target);
        return;
      }
      const url = normalizePanelUrl(item.target);
      if (url === null) {
        showToast(TOAST_URL_INVALID);
        return;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    [navigate, setLastLaunch, showToast],
  );

  /**
   * 启动菜单里的项激活后先关菜单再启动。
   * 顺序不能反：先导航会卸载本组件，`closeMenu` 落到已卸载的订阅上，
   * 菜单开合状态就留在 store 里，下次进桌面会带着一个开着的菜单。
   */
  const handleMenuActivate = useCallback(
    (item: DesktopItem): void => {
      closeMenu();
      handleActivate(item);
    },
    [closeMenu, handleActivate],
  );

  /** 桌面图标的右键 / 长按：位置标记为 desktop，菜单给「从桌面移除」。 */
  const handleDesktopMenu = useCallback(
    (item: DesktopItem, point: { x: number; y: number }): void => {
      setContextTarget({ item, placement: 'desktop', point });
    },
    [],
  );

  /** 启动菜单项的右键 / 长按：同一份菜单，位置标记为 menu，菜单给「钉到桌面」。 */
  const handleMenuItemMenu = useCallback(
    (item: DesktopItem, point: { x: number; y: number }): void => {
      setContextTarget({ item, placement: 'menu', point });
    },
    [],
  );

  const closeContext = useCallback((): void => {
    setContextTarget(null);
  }, []);

  /** 右键菜单里的「打开」：关菜单后启动，与图标单击同一路径。 */
  const handleContextOpen = useCallback(
    (item: DesktopItem): void => {
      closeContext();
      handleActivate(item);
    },
    [closeContext, handleActivate],
  );

  /** 写操作的统一收口：成功提示固定文案，失败把服务端 message 直接给用户。 */
  const { mutate: mutateUpdate } = updateItem;
  const runUpdate = useCallback(
    (item: DesktopItem, body: UpdatePanelItemRequest, success: string): void => {
      if (item.panelId === null) return;
      mutateUpdate(
        { id: item.panelId, body },
        {
          onSuccess: () => {
            showToast(success);
          },
          onError: (error) => {
            showToast(readErrorMessage(error));
          },
        },
      );
    },
    [showToast, mutateUpdate],
  );

  const handlePin = useCallback(
    (item: DesktopItem): void => {
      runUpdate(item, { placement: 'desktop' }, TOAST_PIN);
    },
    [runUpdate],
  );

  const handleUnpin = useCallback(
    (item: DesktopItem): void => {
      runUpdate(item, { placement: 'menu' }, TOAST_UNPIN);
    },
    [runUpdate],
  );

  /** 隐藏与取消隐藏是同一个开关，文案由当前状态决定，动作本身不变。 */
  const handleToggleHidden = useCallback(
    (item: DesktopItem): void => {
      const next = !item.hidden;
      runUpdate(item, { hidden: next }, next ? '已隐藏，可在启动菜单取消' : '已恢复到桌面');
    },
    [runUpdate],
  );

  const handleStartRename = useCallback((item: DesktopItem): void => {
    if (item.builtin) return;
    setEditing({ id: item.id, field: 'title' });
  }, []);

  const handleStartEditLink = useCallback((item: DesktopItem): void => {
    if (item.builtin) return;
    setEditing({ id: item.id, field: 'target' });
  }, []);

  const handleEditCancel = useCallback((): void => {
    setEditing(null);
  }, []);

  /**
   * 提交行内编辑。
   *
   * 空串与未改动都直接退出编辑态：给用户报一个「标题不能为空」的错误
   * 比静默保持原值更打扰，而重命名本身就是可反复的操作。
   *
   * 改链接先过 `normalizePanelUrl` 再提交：服务端也会校验一次，但本地先挡住
   * 能省掉一次必然失败的请求，且提示与点击时的提示是同一句。
   */
  const handleEditCommit = useCallback(
    (item: DesktopItem, value: string): void => {
      const field = editing?.field ?? 'title';
      setEditing(null);
      const next = value.trim();
      if (next.length === 0) return;
      if (field === 'title') {
        if (next === item.title) return;
        runUpdate(item, { title: next }, '已重命名');
        return;
      }
      if (next === item.target) return;
      const normalized = normalizePanelUrl(next);
      if (normalized === null) {
        showToast(TOAST_URL_INVALID);
        return;
      }
      runUpdate(item, { target: normalized }, '已更新链接');
    },
    [editing, runUpdate, showToast],
  );

  const handleDeleteRequest = useCallback((item: DesktopItem): void => {
    setPendingDelete(item);
  }, []);

  const handleDeleteCancel = useCallback((): void => {
    setPendingDelete(null);
  }, []);

  const handleDeleteConfirm = useCallback((): void => {
    const target = pendingDelete;
    if (target === null || target.panelId === null) {
      setPendingDelete(null);
      return;
    }
    deleteItem.mutate(target.panelId, {
      onSuccess: () => {
        setPendingDelete(null);
        showToast(TOAST_DELETE);
      },
      onError: (error) => {
        setPendingDelete(null);
        showToast(readErrorMessage(error));
      },
    });
  }, [deleteItem, pendingDelete, showToast]);

  /**
   * 拖拽重排提交。
   *
   * 网格里含内置应用，而服务端只认识面板项主键，因此先按 `panelId` 过滤；
   * 内置应用的相对位置由服务端固定排在前面，前端不参与。
   */
  const handleReorder = useCallback(
    (orderedIds: readonly string[]): void => {
      const byId = new Map<string, DesktopItem>(items.desktop.map((item) => [item.id, item]));
      const panelIds: string[] = [];
      for (const id of orderedIds) {
        const found = byId.get(id);
        if (found === undefined || found.panelId === null) continue;
        panelIds.push(found.panelId);
      }
      if (panelIds.length === 0) return;
      reorderItems.mutate(
        { placement: 'desktop', orderedIds: panelIds },
        {
          onError: (error) => {
            showToast(readErrorMessage(error));
          },
        },
      );
    },
    [items.desktop, reorderItems, showToast],
  );

  /** 离开桌面（进入应用）时清掉瞬时态，避免返回时带着上一轮的弹层与焦点。 */
  useEffect(() => () => resetTransient(), [resetTransient]);

  /**
   * 重命名与删除都按 id 定位当前对象，而不是持有旧快照：
   * 乐观更新会把同一个 id 的 title 换掉，拿旧快照渲染会看到改之前的标题。
   */
  const pendingDeleteTitle = pendingDelete?.title ?? '';

  /** 编辑中的项被删除或换了位置时，编辑态必须退出，否则输入框挂在不存在的项上。 */
  const editingRef = useRef<string | null>(null);
  useEffect(() => {
    editingRef.current = editing === null ? null : editing.id;
  }, [editing]);
  useEffect(() => {
    const current = editingRef.current;
    if (current === null) return;
    if (items.desktop.some((item) => item.id === current)) return;
    setEditing(null);
  }, [items.desktop]);

  const dock = items.dock[0];

  /** 只有「改标题」复用网格的行内输入框；「改链接」同样走那一套，靠 field 区分。 */
  const editingId = editing === null ? null : editing.id;
  const editingField = editing === null ? 'title' : editing.field;

  return (
    <div className={styles.shell}>
      <div className={styles.wallpaper} aria-hidden="true" />
      <div className={styles.wallpaperMask} aria-hidden="true" />

      <nav className={styles.rail} aria-label="系统栏">
        <span className={styles.railBrand} aria-hidden="true">
          Y
        </span>

        <div className={styles.railItems}>
          <button
            type="button"
            className={styles.railButton}
            onClick={toggleMenu}
            aria-label="启动菜单"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            title="启动菜单"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path
                d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        {/*
          已打开的窗口列在系统栏中段：最小化后窗口从桌面消失，
          这里是把它找回来的固定入口，同时也是「运行中」的可视标识。
          不走 navigate：窗口已存在时只需恢复 + 置顶，
          否则会被路由重放成一次空白重开。
        */}
        <div className={styles.railWindows} aria-label="已打开的应用">
          {Object.values(windowMap).map((win) => (
            <button
              key={win.id}
              type="button"
              className={styles.railButton}
              data-open-window={win.id}
              data-minimized={win.minimized ? 'true' : 'false'}
              data-active={win.id === activeWindowId ? 'true' : 'false'}
              onClick={() => {
                useWindowStore.getState().minimize(win.id, false);
                useWindowStore.getState().activate(win.id);
              }}
              aria-label={`切换到「${win.title}」`}
              title={win.title}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M4 6h16v12H4z M4 6l8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ))}
        </div>

        <span className={styles.railFoot}>
          {dock === undefined ? null : (
            <button
              type="button"
              className={styles.railButton}
              onClick={() => {
                resetTransient();
                navigate(dock.target);
              }}
              aria-label={dock.title}
              title={dock.title}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21c0-4 4-6 8-6s8 2 8 6" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </span>
      </nav>

      <div className={styles.stage}>
        <DesktopGrid
          items={items.desktop}
          onActivate={handleActivate}
          onMenu={handleDesktopMenu}
          onReorder={handleReorder}
          editingId={editingId}
          editingField={editingField}
          onStartRename={handleStartRename}
          onRenameCommit={handleEditCommit}
          onRenameCancel={handleEditCancel}
        />
      </div>

      <DesktopStatus authenticated={items.authenticated} />

      {/*
        窗口层：应用内容在这里渲染，桌面壳不卸载。
        `children` 按窗口 id 给出内容——窗口 id 与路由族一一对应
        （见 features/desktop/window-route.ts），因此同一窗口内切换路由
        （查信 → 详情、写信 → 已寄出）只是替换内容，不新建窗口。
      */}
      <WindowLayer>
        {(windowId) => (
          <Suspense fallback={<RouteFallback />}>
            <WindowRouteOutlet windowId={windowId} />
          </Suspense>
        )}
      </WindowLayer>

      <LaunchMenu
        open={menuOpen}
        items={items.menu}
        onClose={closeMenu}
        onActivate={handleMenuActivate}
        onMenu={handleMenuItemMenu}
      />

      <ContextMenu
        target={contextTarget}
        onClose={closeContext}
        onOpen={handleContextOpen}
        onPin={handlePin}
        onUnpin={handleUnpin}
        onRename={handleStartRename}
        onEditLink={handleStartEditLink}
        onToggleHidden={handleToggleHidden}
        onDelete={handleDeleteRequest}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`删除「${pendingDeleteTitle}」`}
        description="永久删除，不可恢复。删除后它不会出现在桌面，也不会出现在启动菜单。"
        confirmLabel="永久删除"
        pending={deleteItem.isPending}
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
      />

      <Toast />
    </div>
  );
}
