/**
 * 首页：桌面。
 *
 * 桌面化方案见 `docs/05-desktop/01-形态与信息架构.md`。
 * 本轮落地桌面壳与内置应用图标；用户书签、启动菜单、右键菜单在后续步骤接入。
 */
import { DesktopShell } from '../../components/DesktopShell/DesktopShell';

/** 首页（桌面）。 */
export function HomePage() {
  return <DesktopShell />;
}
