import { Capacitor } from '@capacitor/core';
import {
  LocalNotifications,
  type LocalNotificationSchema,
} from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import type { GameEvent } from '@gacha-calendar/shared';
import { isTauriDesktop } from '@/platform/tauriRuntime';
import {
  allocateNotificationId,
  buildDeliveryDedupKey,
  buildReminderPlan,
  computeScheduleDiff,
  createEmptyReminderState,
  NOTIFICATION_CHANNELS,
  type NotificationChannelId,
  type ReminderPersistedState,
  type ScheduledLedgerEntry,
} from '@/services/notificationEngine';
import { formatBeijingIso } from '@/services/time';
import type { UserPreferences } from '@/storage/db';

const LEDGER_PREFS_KEY = 'gacha_reminder_ledger_v1';
const DESKTOP_DELIVERY_GRACE_MS = 15 * 60 * 1000;
const DELIVERED_LEDGER_RETENTION_MS = 24 * 60 * 60 * 1000;
const DEDUP_KEY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export type PermissionValue = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface ChannelStatusInfo {
  id: NotificationChannelId;
  name: string;
  enabled: boolean;
}

export interface NotificationPermissionState {
  platform: 'android-native' | 'tauri-desktop' | 'web';
  postNotifications: PermissionValue;
  exactAlarm: PermissionValue;
  channels: ChannelStatusInfo[];
  hasDisabledChannel: boolean;
  isSimulated?: boolean;
}

export interface DevPermissionSimulation {
  active: boolean;
  postNotifications: PermissionValue;
  exactAlarm: PermissionValue;
  channelDisabled: boolean;
}

export interface ReconcileSummary {
  scheduledCount: number;
  deliveredCount: number;
  added: number;
  canceled: number;
  unchanged: number;
  degradedToInexact: boolean;
  degradeReason: string | null;
  channelWarning: string | null;
  ledger: ScheduledLedgerEntry[];
  reconciledAt: string;
}

function isSecurityOrExactError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /SecurityException|SCHEDULE_EXACT_ALARM|exact|alarm/i.test(msg);
}

export async function loadReminderState(): Promise<ReminderPersistedState> {
  try {
    const { value } = await Preferences.get({ key: LEDGER_PREFS_KEY });
    if (value) {
      const parsed = JSON.parse(value) as Partial<ReminderPersistedState>;
      return {
        ...createEmptyReminderState(),
        ...parsed,
        idMap: parsed.idMap ?? {},
        ledger: parsed.ledger ?? {},
        deliveredRedeemKeys: parsed.deliveredRedeemKeys ?? {},
        deliveredKeys: parsed.deliveredKeys ?? {},
      };
    }
  } catch {
    // Fallback below
  }
  try {
    const raw = localStorage.getItem(LEDGER_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReminderPersistedState>;
      return {
        ...createEmptyReminderState(),
        ...parsed,
        idMap: parsed.idMap ?? {},
        ledger: parsed.ledger ?? {},
        deliveredRedeemKeys: parsed.deliveredRedeemKeys ?? {},
        deliveredKeys: parsed.deliveredKeys ?? {},
      };
    }
  } catch {
    // Ignore
  }
  return createEmptyReminderState();
}

export async function saveReminderState(state: ReminderPersistedState): Promise<void> {
  const serialized = JSON.stringify(state);
  try {
    await Preferences.set({ key: LEDGER_PREFS_KEY, value: serialized });
  } catch {
    try {
      localStorage.setItem(LEDGER_PREFS_KEY, serialized);
    } catch {
      // Ignore
    }
  }
}

function pruneReminderHistory(state: ReminderPersistedState, nowMs: number): boolean {
  let dirty = false;
  for (const [k, entry] of Object.entries(state.ledger)) {
    if (
      entry.status === 'delivered' &&
      nowMs - (entry.deliveredAtMs ?? entry.triggerAtMs) > DELIVERED_LEDGER_RETENTION_MS
    ) {
      delete state.ledger[k];
      dirty = true;
    }
  }
  for (const [dedupKey, ts] of Object.entries(state.deliveredKeys)) {
    if (nowMs - ts > DEDUP_KEY_RETENTION_MS) {
      delete state.deliveredKeys[dedupKey];
      dirty = true;
    }
  }
  return dirty;
}

export class CrossPlatformNotificationEngine {
  private devSimulation: DevPermissionSimulation | null = null;
  private channelsInitialized = false;
  private listenerRegistered = false;
  private opChain: Promise<unknown> = Promise.resolve();

  get isNativeAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  }

  get isTauriDesktop(): boolean {
    return !this.isNativeAndroid && isTauriDesktop();
  }

  private runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opChain.then(task, task);
    this.opChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  setDevSimulation(sim: DevPermissionSimulation | null): void {
    if (!import.meta.env.DEV) return;
    this.devSimulation = sim?.active ? sim : null;
  }

  getDevSimulation(): DevPermissionSimulation | null {
    return import.meta.env.DEV ? this.devSimulation : null;
  }

  /**
   * Ensures all 3 NotificationChannels exist on Android 8+ and attaches a delivery listener
   * so the UI honestly separates "scheduled" vs "delivered".
   */
  async initialize(): Promise<void> {
    if (!this.isNativeAndroid) return;

    if (!this.channelsInitialized) {
      for (const ch of NOTIFICATION_CHANNELS) {
        try {
          await LocalNotifications.createChannel({
            id: ch.id,
            name: ch.name,
            description: ch.description,
            importance: ch.importance,
            visibility: ch.visibility,
            vibration: ch.vibration,
          });
        } catch {
          // Ignore channel creation error on unsupported Android API levels
        }
      }
      this.channelsInitialized = true;
    }

    if (!this.listenerRegistered) {
      try {
        await LocalNotifications.addListener('localNotificationReceived', (notification) => {
          void this.markDeliveredById(notification.id);
        });
        this.listenerRegistered = true;
      } catch {
        // Ignore listener error
      }
    }
  }

  private async markDeliveredById(notificationId: number): Promise<void> {
    await this.runSerialized(async () => {
      const state = await loadReminderState();
      let changed = false;
      const nowMs = Date.now();
      for (const entry of Object.values(state.ledger)) {
        if (entry.notificationId === notificationId && entry.status !== 'delivered') {
          entry.status = 'delivered';
          entry.deliveredAtMs = nowMs;
          state.deliveredKeys[buildDeliveryDedupKey(entry.logicalKey, entry.triggerAtMs)] = nowMs;
          if (entry.channelId === 'gacha_redeem') {
            state.deliveredRedeemKeys[entry.logicalKey] = nowMs;
          }
          changed = true;
        }
      }
      if (changed) {
        await saveReminderState(state);
      }
    });
  }

  async checkPermissions(): Promise<NotificationPermissionState> {
    if (import.meta.env.DEV && this.devSimulation?.active) {
      const channels: ChannelStatusInfo[] = NOTIFICATION_CHANNELS.map((ch) => ({
        id: ch.id,
        name: ch.name,
        enabled: !this.devSimulation!.channelDisabled,
      }));
      return {
        platform: 'android-native',
        postNotifications: this.devSimulation.postNotifications,
        exactAlarm: this.devSimulation.exactAlarm,
        channels,
        hasDisabledChannel: this.devSimulation.channelDisabled,
        isSimulated: true,
      };
    }

    if (this.isNativeAndroid) {
      await this.initialize();
      let postNotifications: PermissionValue = 'prompt';
      let exactAlarm: PermissionValue = 'unsupported';
      const channels: ChannelStatusInfo[] = NOTIFICATION_CHANNELS.map((c) => ({
        id: c.id,
        name: c.name,
        enabled: true,
      }));

      try {
        const perm = await LocalNotifications.checkPermissions();
        postNotifications =
          perm.display === 'granted'
            ? 'granted'
            : perm.display === 'denied'
              ? 'denied'
              : 'prompt';
      } catch {
        postNotifications = 'unsupported';
      }

      try {
        const exact = await LocalNotifications.checkExactNotificationSetting();
        exactAlarm =
          exact.exact_alarm === 'granted'
            ? 'granted'
            : exact.exact_alarm === 'denied'
              ? 'denied'
              : 'prompt';
      } catch {
        exactAlarm = 'unsupported';
      }

      try {
        const listed = await LocalNotifications.listChannels();
        const foundMap = new Map(listed.channels.map((c) => [c.id, c]));
        for (const ch of channels) {
          const nativeCh = foundMap.get(ch.id);
          if (nativeCh && nativeCh.importance !== undefined && Number(nativeCh.importance) === 0) {
            ch.enabled = false;
          }
        }
      } catch {
        // Ignore on API < 26
      }

      return {
        platform: 'android-native',
        postNotifications,
        exactAlarm,
        channels,
        hasDisabledChannel: channels.some((c) => !c.enabled),
      };
    }

    if (this.isTauriDesktop) {
      let postNotifications: PermissionValue = 'prompt';
      try {
        const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
        const granted = await isPermissionGranted();
        postNotifications = granted ? 'granted' : 'prompt';
      } catch {
        postNotifications = 'unsupported';
      }

      return {
        platform: 'tauri-desktop',
        postNotifications,
        exactAlarm: 'unsupported',
        channels: NOTIFICATION_CHANNELS.map((c) => ({
          id: c.id,
          name: c.name,
          enabled: postNotifications === 'granted',
        })),
        hasDisabledChannel: false,
      };
    }

    // Web / PWA fallback
    const webPerm: PermissionValue =
      typeof Notification === 'undefined'
        ? 'unsupported'
        : Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
            ? 'denied'
            : 'prompt';

    return {
      platform: 'web',
      postNotifications: webPerm,
      exactAlarm: 'unsupported',
      channels: NOTIFICATION_CHANNELS.map((c) => ({
        id: c.id,
        name: c.name,
        enabled: webPerm !== 'denied',
      })),
      hasDisabledChannel: webPerm === 'denied',
    };
  }

  async requestNotificationPermission(): Promise<PermissionValue> {
    if (this.isNativeAndroid) {
      const res = await LocalNotifications.requestPermissions();
      return res.display === 'granted'
        ? 'granted'
        : res.display === 'denied'
          ? 'denied'
          : 'prompt';
    }
    if (this.isTauriDesktop) {
      try {
        const { isPermissionGranted, requestPermission } = await import(
          '@tauri-apps/plugin-notification'
        );
        if (await isPermissionGranted()) return 'granted';
        const res = await requestPermission();
        return res === 'granted' ? 'granted' : res === 'denied' ? 'denied' : 'prompt';
      } catch {
        return 'unsupported';
      }
    }
    if (typeof Notification === 'undefined') return 'unsupported';
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : res === 'denied' ? 'denied' : 'prompt';
  }

  async openExactAlarmSettings(): Promise<{ ok: boolean; message: string }> {
    if (this.isNativeAndroid) {
      try {
        const res = await LocalNotifications.changeExactNotificationSetting();
        return {
          ok: res.exact_alarm === 'granted',
          message:
            res.exact_alarm === 'granted'
              ? '精确闹钟权限已开启，将自动重新对账排程。'
              : '已返回应用，当前精确闹钟仍未授权，将继续使用非精确提醒。',
        };
      } catch {
        return {
          ok: false,
          message: '无法拉起系统精确闹钟设置页，请前往系统设置 -> 应用 -> 闹钟和提醒手动开启。',
        };
      }
    }
    if (this.isTauriDesktop) {
      return {
        ok: true,
        message: 'Windows 桌面端通过系统托盘常驻轮询触发原生 Toast 通知，无需 Android 精确闹钟权限。',
      };
    }
    return {
      ok: false,
      message: '精确闹钟权限仅适用于 Android 12+ 原生客户端（当前为桌面/浏览器环境）。',
    };
  }

  async sendTestNotification(): Promise<{ ok: boolean; message: string }> {
    const title = '巡星历 · 本地提醒测试';
    const body = '收到此通知表示当前通知渠道可用；国产 ROM 建议同时导出 .ics 到系统日历兜底。';

    if (this.isNativeAndroid) {
      await this.initialize();
      const perm = await this.checkPermissions();
      if (perm.postNotifications !== 'granted') {
        return { ok: false, message: '尚未授予通知权限，请先点击「授权通知权限」。' };
      }
      if (perm.hasDisabledChannel) {
        return { ok: false, message: '检测到通知渠道已在系统设置中关闭，请先开启渠道。' };
      }
      try {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: 99_999,
              title,
              body,
              channelId: 'gacha_urgent',
              schedule: {
                at: new Date(Date.now() + 2000),
                allowWhileIdle: perm.exactAlarm === 'granted',
              },
            },
          ],
        });
        return { ok: true, message: '已向系统排程测试通知（约 2 秒后送达，请留意状态栏）。' };
      } catch (err) {
        if (isSecurityOrExactError(err)) {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: 99_999,
                title,
                body,
                channelId: 'gacha_urgent',
                schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: false },
              },
            ],
          });
          return {
            ok: true,
            message: '精确闹钟被系统拒绝，已自动降级为非精确测试通知（可能略有延迟）。',
          };
        }
        return {
          ok: false,
          message: `测试通知调度失败：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    if (this.isTauriDesktop) {
      try {
        const { isPermissionGranted, requestPermission, sendNotification } = await import(
          '@tauri-apps/plugin-notification'
        );
        let granted = await isPermissionGranted();
        if (!granted) {
          const res = await requestPermission();
          granted = res === 'granted';
        }
        if (!granted) {
          return {
            ok: false,
            message: 'Windows 通知权限未开启，请在系统「通知和操作」设置中允许「巡星历」发送通知。',
          };
        }
        sendNotification({
          title,
          body: '收到此 Windows 系统通知表示桌面托盘提醒正常可用；关闭窗口后程序将最小化到系统托盘继续守护临期活动。',
        });
        return {
          ok: true,
          message: '已发送 Windows 原生测试通知（请留意右下角系统通知中心）。',
        };
      } catch (err) {
        return {
          ok: false,
          message: `Windows 通知发送失败：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // Web browser test notification
    if (typeof Notification === 'undefined') {
      return { ok: false, message: '当前浏览器不支持系统通知 API，已为您保留站内待办。' };
    }
    if (Notification.permission === 'default') {
      const granted = await Notification.requestPermission();
      if (granted !== 'granted') {
        return { ok: false, message: '浏览器通知权限未开启，请允许通知或使用 .ics 日历导出。' };
      }
    }
    if (Notification.permission !== 'granted') {
      return { ok: false, message: '浏览器已禁止通知，请在地址栏站点权限中重新开启。' };
    }
    new Notification(title, { body, icon: './icon.svg' });
    return {
      ok: true,
      message: '已发送浏览器测试通知（关闭网页后 PWA 不保证定时触发，强提醒请用安卓/桌面客户端或 .ics）。',
    };
  }

  /**
   * Dispatches due scheduled reminders via Windows native Toast notifications
   * while resident in the Tauri system tray, honoring completion cancellation
   * and persistent idempotent deduplication.
   */
  private async dispatchDesktopDueReminders(
    state: ReminderPersistedState,
    completions: Record<string, string>,
    nowMs: number,
    allowSend: boolean,
  ): Promise<{ fired: number; dirty: boolean }> {
    let dirty = pruneReminderHistory(state, nowMs);
    let fired = 0;

    const dueEntries = Object.values(state.ledger)
      .filter((entry) => entry.status === 'scheduled' && entry.triggerAtMs <= nowMs)
      .sort((a, b) => a.triggerAtMs - b.triggerAtMs);

    if (dueEntries.length === 0) {
      return { fired, dirty };
    }

    let sendNativeToast: ((options: { title: string; body?: string }) => void) | null = null;
    if (allowSend) {
      try {
        const mod = await import('@tauri-apps/plugin-notification');
        sendNativeToast = mod.sendNotification;
      } catch {
        sendNativeToast = null;
      }
    }

    for (const entry of dueEntries) {
      // Honor completion cancellation: if every referenced event was checked off, drop without popping
      const allCompleted =
        entry.eventIds.length > 0 && entry.eventIds.every((id) => Boolean(completions[id]));
      if (allCompleted) {
        delete state.ledger[entry.logicalKey];
        dirty = true;
        continue;
      }

      const dedupKey = buildDeliveryDedupKey(entry.logicalKey, entry.triggerAtMs);
      const alreadyDeliveredAt = state.deliveredKeys[dedupKey];
      if (alreadyDeliveredAt) {
        entry.status = 'delivered';
        entry.deliveredAtMs = alreadyDeliveredAt;
        dirty = true;
        continue;
      }

      // Avoid spamming stale reminders from days ago after prolonged PC shutdown
      const lagMs = nowMs - entry.triggerAtMs;
      if (lagMs > DESKTOP_DELIVERY_GRACE_MS && entry.channelId !== 'gacha_redeem') {
        delete state.ledger[entry.logicalKey];
        dirty = true;
        continue;
      }

      if (!allowSend || !sendNativeToast) {
        // Keep waiting until permission is granted or grace window expires
        continue;
      }

      try {
        sendNativeToast({
          title: entry.title,
          body: entry.body,
        });
        entry.status = 'delivered';
        entry.deliveredAtMs = nowMs;
        state.deliveredKeys[dedupKey] = nowMs;
        if (entry.channelId === 'gacha_redeem') {
          state.deliveredRedeemKeys[entry.logicalKey] = nowMs;
        }
        fired += 1;
        dirty = true;
      } catch {
        // Leave entry intact for retry within grace window
      }
    }

    return { fired, dirty };
  }

  /**
   * Periodic polling hook for Tauri desktop tray residency.
   * Safe no-op (returns null) on Web and Capacitor Android.
   */
  async pollDesktopReminders(
    completions: Record<string, string>,
    nowMs: number = Date.now(),
  ): Promise<{ fired: number; summary: ReconcileSummary } | null> {
    if (!this.isTauriDesktop) return null;

    return this.runSerialized(async () => {
      const perm = await this.checkPermissions();
      const state = await loadReminderState();
      const { fired, dirty } = await this.dispatchDesktopDueReminders(
        state,
        completions,
        nowMs,
        perm.postNotifications === 'granted',
      );
      if (dirty) {
        await saveReminderState(state);
      }

      const ledgerList = Object.values(state.ledger).sort(
        (a, b) => a.triggerAtMs - b.triggerAtMs,
      );

      const channelWarning =
        perm.postNotifications === 'denied'
          ? 'Windows 通知权限已被拒绝，当前仅保留站内待办列表，不会弹出系统通知。'
          : null;

      return {
        fired,
        summary: {
          scheduledCount: ledgerList.filter((i) => i.status === 'scheduled').length,
          deliveredCount: ledgerList.filter((i) => i.status === 'delivered').length,
          added: 0,
          canceled: 0,
          unchanged: ledgerList.filter((i) => i.status === 'scheduled').length,
          degradedToInexact: false,
          degradeReason: null,
          channelWarning,
          ledger: ledgerList,
          reconciledAt: state.lastReconciledAt ?? formatBeijingIso(nowMs),
        },
      };
    });
  }

  /**
   * Diff-based schedule reconciliation (REVIEW.md §2.2 & §2.3):
   * - Cancels obsolete/rescheduled/completed/expired notifications first.
   * - Schedules only added/changed reminders with stable 32-bit IDs.
   * - Automatically degrades to inexact reminders when exact alarm permission is missing
   *   or Android throws SecurityException.
   * - On Tauri desktop, dispatches due reminders via Windows native Toast and retains
   *   future reminders in the persisted ledger for tray polling.
   */
  async reconcileSchedules(
    events: GameEvent[],
    completions: Record<string, string>,
    prefs: UserPreferences,
    nowMs: number = Date.now(),
  ): Promise<ReconcileSummary> {
    return this.runSerialized(async () => {
      await this.initialize();
      const perm = await this.checkPermissions();
      const state = await loadReminderState();

      if (this.isTauriDesktop) {
        // Dispatch any reminders that already came due before pruning or diffing
        await this.dispatchDesktopDueReminders(
          state,
          completions,
          nowMs,
          perm.postNotifications === 'granted',
        );
      } else {
        pruneReminderHistory(state, nowMs);
        // Clean up expired entries from ledger before diffing
        for (const [k, entry] of Object.entries(state.ledger)) {
          if (entry.status === 'scheduled' && entry.triggerAtMs <= nowMs) {
            delete state.ledger[k];
          }
        }
      }

      // Also reconcile against Android system pending list (detects OS reboot / force-stop wipe!)
      if (this.isNativeAndroid) {
        try {
          const pending = await LocalNotifications.getPending();
          const pendingIds = new Set(pending.notifications.map((n) => n.id));
          for (const [k, entry] of Object.entries(state.ledger)) {
            if (entry.status === 'scheduled' && !pendingIds.has(entry.notificationId)) {
              // Alarm was wiped by OS reboot / force-stop / revoked exact permission -> force reschedule
              delete state.ledger[k];
            }
          }
        } catch {
          // Ignore if getPending unavailable
        }
      }

      const desiredPlan = buildReminderPlan({
        events,
        subscribedGames: prefs.subscribedGames,
        completions,
        reminders: prefs.reminders,
        deliveredRedeemKeys: state.deliveredRedeemKeys,
        nowMs,
      });

      const isDesktop = perm.platform === 'tauri-desktop';
      const wantExact = !isDesktop && prefs.exactAlarmEnabled && perm.exactAlarm === 'granted';
      let degradedToInexact =
        !isDesktop && prefs.exactAlarmEnabled && perm.exactAlarm !== 'granted';
      let degradeReason: string | null = degradedToInexact
        ? perm.platform === 'android-native'
          ? '未授予精确闹钟权限（SCHEDULE_EXACT_ALARM），已降级为非精确提醒，触发可能存在数分钟延迟。'
          : '当前运行于浏览器环境，原生定时提醒将在 Android / Windows 桌面客户端生效（建议导出 .ics 强提醒）。'
        : null;

      const channelWarning = perm.hasDisabledChannel
        ? '检测到应用通知或对应通知渠道已关闭，系统可能静默拦截提醒，请在系统设置中重新开启。'
        : perm.postNotifications === 'denied'
          ? '通知权限已被拒绝，当前仅保留站内待办列表，不会弹出系统通知。'
          : null;

      // Diff only against active `scheduled` entries so recently delivered history stays intact
      const activeScheduledLedger: Record<string, ScheduledLedgerEntry> = {};
      for (const [k, entry] of Object.entries(state.ledger)) {
        if (entry.status === 'scheduled') {
          activeScheduledLedger[k] = entry;
        }
      }

      const diff = computeScheduleDiff(activeScheduledLedger, desiredPlan, wantExact);

      // 1. Cancel obsolete / rescheduled alarms first
      if (this.isNativeAndroid && diff.toCancel.length > 0) {
        try {
          await LocalNotifications.cancel({
            notifications: diff.toCancel.map((c) => ({ id: c.notificationId })),
          });
        } catch {
          // Continue reconciling ledger even if OS already cleared the alarm
        }
      }
      for (const old of diff.toCancel) {
        delete state.ledger[old.logicalKey];
      }

      // 2. Schedule added / updated alarms with collision-free 32-bit IDs
      let idMap = state.idMap;
      const nativeBatch: LocalNotificationSchema[] = [];
      const stagedEntries: ScheduledLedgerEntry[] = [];

      for (const plan of diff.toSchedule) {
        const allocated = allocateNotificationId(plan.logicalKey, idMap);
        idMap = allocated.updatedMap;

        const useExact = wantExact && plan.allowWhileIdle;
        const entry: ScheduledLedgerEntry = {
          logicalKey: plan.logicalKey,
          notificationId: allocated.id,
          eventIds: plan.eventIds,
          channelId: plan.channelId,
          triggerAtMs: plan.triggerAtMs,
          title: plan.title,
          body: plan.body,
          allowWhileIdle: plan.allowWhileIdle,
          exactUsed: useExact,
          status: 'scheduled',
          scheduledAtMs: nowMs,
        };
        stagedEntries.push(entry);

        nativeBatch.push({
          id: allocated.id,
          title: plan.title,
          body: plan.body,
          channelId: plan.channelId,
          schedule: {
            at: new Date(plan.triggerAtMs),
            allowWhileIdle: useExact,
          },
          extra: {
            logicalKey: plan.logicalKey,
            eventIds: plan.eventIds,
          },
        });
      }

      if (this.isNativeAndroid && nativeBatch.length > 0 && perm.postNotifications === 'granted') {
        try {
          await LocalNotifications.schedule({ notifications: nativeBatch });
        } catch (err) {
          if (isSecurityOrExactError(err)) {
            // Graceful fallback: downgrade entire batch to inexact scheduling
            degradedToInexact = true;
            degradeReason =
              '系统调度精确闹钟抛出 SecurityException，已自动降级为非精确提醒（可能略有延迟）。';
            const fallbackBatch = nativeBatch.map((n) => ({
              ...n,
              schedule: { at: n.schedule!.at, allowWhileIdle: false },
            }));
            try {
              await LocalNotifications.schedule({ notifications: fallbackBatch });
            } catch {
              // Keep in-app ledger visible with warning
            }
            for (const e of stagedEntries) {
              e.exactUsed = false;
            }
          }
        }
      }

      // On Tauri desktop, immediately fire newly discovered livestream redeem-code alerts
      // to prevent any reconciliation race before the next polling tick.
      let sendDesktopRedeem: ((options: { title: string; body?: string }) => void) | null = null;
      if (
        this.isTauriDesktop &&
        perm.postNotifications === 'granted' &&
        stagedEntries.some((e) => e.channelId === 'gacha_redeem')
      ) {
        try {
          const mod = await import('@tauri-apps/plugin-notification');
          sendDesktopRedeem = mod.sendNotification;
        } catch {
          sendDesktopRedeem = null;
        }
      }

      for (const entry of stagedEntries) {
        const dedupKey = buildDeliveryDedupKey(entry.logicalKey, entry.triggerAtMs);
        const priorDeliveredAt = state.deliveredKeys[dedupKey];
        if (priorDeliveredAt) {
          entry.status = 'delivered';
          entry.deliveredAtMs = priorDeliveredAt;
          state.ledger[entry.logicalKey] = entry;
          continue;
        }

        if (
          this.isTauriDesktop &&
          entry.channelId === 'gacha_redeem' &&
          sendDesktopRedeem &&
          !state.deliveredRedeemKeys[entry.logicalKey]
        ) {
          try {
            sendDesktopRedeem({ title: entry.title, body: entry.body });
            entry.status = 'delivered';
            entry.deliveredAtMs = nowMs;
            state.deliveredKeys[dedupKey] = nowMs;
            state.deliveredRedeemKeys[entry.logicalKey] = nowMs;
          } catch {
            // Keep scheduled so the tray poller can retry
          }
          state.ledger[entry.logicalKey] = entry;
          continue;
        }

        state.ledger[entry.logicalKey] = entry;
        if (!this.isTauriDesktop && entry.channelId === 'gacha_redeem') {
          state.deliveredRedeemKeys[entry.logicalKey] = nowMs;
        }
      }

      const reconciledAt = formatBeijingIso(nowMs);
      state.idMap = idMap;
      state.lastReconciledAt = reconciledAt;
      state.degradedToInexact = degradedToInexact;
      state.degradeReason = degradeReason;
      await saveReminderState(state);

      const ledgerList = Object.values(state.ledger).sort(
        (a, b) => a.triggerAtMs - b.triggerAtMs,
      );

      return {
        scheduledCount: ledgerList.filter((i) => i.status === 'scheduled').length,
        deliveredCount: ledgerList.filter((i) => i.status === 'delivered').length,
        added: diff.toSchedule.length,
        canceled: diff.toCancel.length,
        unchanged: diff.unchanged.length,
        degradedToInexact,
        degradeReason,
        channelWarning,
        ledger: ledgerList,
        reconciledAt,
      };
    });
  }

  async cancelForEvent(eventId: string): Promise<void> {
    await this.runSerialized(async () => {
      const state = await loadReminderState();
      const toRemove = Object.values(state.ledger).filter(
        (e) => e.status === 'scheduled' && e.eventIds.includes(eventId),
      );
      if (toRemove.length === 0) return;

      if (this.isNativeAndroid) {
        try {
          await LocalNotifications.cancel({
            notifications: toRemove.map((e) => ({ id: e.notificationId })),
          });
        } catch {
          // Ignore
        }
      }
      for (const e of toRemove) {
        delete state.ledger[e.logicalKey];
      }
      await saveReminderState(state);
    });
  }
}

export const notificationEngine = new CrossPlatformNotificationEngine();
