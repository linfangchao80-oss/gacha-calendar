import { Capacitor } from '@capacitor/core';
import {
  LocalNotifications,
  type LocalNotificationSchema,
} from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import type { GameEvent } from '@gacha-calendar/shared';
import {
  allocateNotificationId,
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

export type PermissionValue = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface ChannelStatusInfo {
  id: NotificationChannelId;
  name: string;
  enabled: boolean;
}

export interface NotificationPermissionState {
  platform: 'android-native' | 'web';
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
      };
    }
  } catch {
    // Fallback below
  }
  try {
    const raw = localStorage.getItem(LEDGER_PREFS_KEY);
    if (raw) {
      return { ...createEmptyReminderState(), ...(JSON.parse(raw) as Partial<ReminderPersistedState>) };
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

export class CrossPlatformNotificationEngine {
  private devSimulation: DevPermissionSimulation | null = null;
  private channelsInitialized = false;
  private listenerRegistered = false;

  get isNativeAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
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
    const state = await loadReminderState();
    let changed = false;
    for (const entry of Object.values(state.ledger)) {
      if (entry.notificationId === notificationId && entry.status !== 'delivered') {
        entry.status = 'delivered';
        entry.deliveredAtMs = Date.now();
        if (entry.channelId === 'gacha_redeem') {
          state.deliveredRedeemKeys[entry.logicalKey] = Date.now();
        }
        changed = true;
      }
    }
    if (changed) {
      await saveReminderState(state);
    }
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
              schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: perm.exactAlarm === 'granted' },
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
    return { ok: true, message: '已发送浏览器测试通知（关闭网页后 PWA 不保证定时触发，强提醒请用安卓客户端或 .ics）。' };
  }

  /**
   * Diff-based schedule reconciliation (REVIEW.md §2.2 & §2.3):
   * - Cancels obsolete/rescheduled/completed/expired notifications first.
   * - Schedules only added/changed reminders with stable 32-bit IDs.
   * - Automatically degrades to inexact reminders when exact alarm permission is missing
   *   or Android throws SecurityException.
   */
  async reconcileSchedules(
    events: GameEvent[],
    completions: Record<string, string>,
    prefs: UserPreferences,
    nowMs: number = Date.now(),
  ): Promise<ReconcileSummary> {
    await this.initialize();
    const perm = await this.checkPermissions();
    const state = await loadReminderState();

    // Clean up expired entries from ledger before diffing
    for (const [k, entry] of Object.entries(state.ledger)) {
      if (entry.status === 'scheduled' && entry.triggerAtMs <= nowMs) {
        delete state.ledger[k];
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

    const wantExact = prefs.exactAlarmEnabled && perm.exactAlarm === 'granted';
    let degradedToInexact = prefs.exactAlarmEnabled && perm.exactAlarm !== 'granted';
    let degradeReason: string | null = degradedToInexact
      ? perm.platform === 'android-native'
        ? '未授予精确闹钟权限（SCHEDULE_EXACT_ALARM），已降级为非精确提醒，触发可能存在数分钟延迟。'
        : '当前运行于桌面/浏览器环境，原生精确闹钟将在 Android 客户端生效（建议导出 .ics 强提醒）。'
      : null;

    const channelWarning = perm.hasDisabledChannel
      ? '检测到应用通知或对应通知渠道已关闭，系统可能静默拦截提醒，请在系统设置中重新开启。'
      : perm.postNotifications === 'denied'
        ? '通知权限已被拒绝，当前仅保留站内待办列表，不会弹出系统通知。'
        : null;

    const diff = computeScheduleDiff(state.ledger, desiredPlan, wantExact);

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

    for (const entry of stagedEntries) {
      state.ledger[entry.logicalKey] = entry;
      if (entry.channelId === 'gacha_redeem') {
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
  }

  async cancelForEvent(eventId: string): Promise<void> {
    const state = await loadReminderState();
    const toRemove = Object.values(state.ledger).filter((e) =>
      e.eventIds.includes(eventId),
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
  }
}

export const notificationEngine = new CrossPlatformNotificationEngine();
