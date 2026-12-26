/**
 * Runtime-isolated Tauri v2 desktop bridge.
 *
 * All @tauri-apps/* imports are strictly lazy-loaded behind `isTauriDesktop()`
 * so pure Web/PWA and Capacitor Android bundles never execute Tauri IPC calls.
 */

export const TRAY_SYNC_EVENT = 'tray://sync-now';

export function isTauriDesktop(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

/**
 * Subscribes to the Rust system tray "立即同步数据" menu event.
 * Returns an unlisten function in Tauri desktop, or null on Web/Android.
 */
export async function listenTraySyncEvent(
  handler: () => void,
): Promise<(() => void) | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen(TRAY_SYNC_EVENT, () => {
      handler();
    });
    return unlisten;
  } catch {
    return null;
  }
}

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { isEnabled } = await import('@tauri-apps/plugin-autostart');
    return await isEnabled();
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(
  enabled: boolean,
): Promise<{ ok: boolean; enabled: boolean; message: string }> {
  if (!isTauriDesktop()) {
    return {
      ok: false,
      enabled: false,
      message: '开机静默自启仅适用于 Windows 桌面客户端。',
    };
  }
  try {
    const { enable, disable, isEnabled } = await import('@tauri-apps/plugin-autostart');
    if (enabled) {
      await enable();
    } else {
      await disable();
    }
    const actual = await isEnabled();
    return {
      ok: actual === enabled,
      enabled: actual,
      message: actual
        ? '已开启「开机静默启动到托盘」，下次开机将在系统托盘静默守护提醒。'
        : '已关闭开机自启。',
    };
  } catch (err) {
    return {
      ok: false,
      enabled: false,
      message: `修改开机自启失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
