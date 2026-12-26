import type { GameEvent } from '@gacha-calendar/shared';
import type { UserPreferences } from '@/storage/db';

export interface NotificationPermissionState {
  postNotifications: 'granted' | 'denied' | 'prompt' | 'unsupported';
  exactAlarm: 'granted' | 'denied' | 'unsupported';
  channelEnabled: boolean;
}

export interface NotificationAdapter {
  readonly platform: 'web' | 'capacitor';
  checkPermissions(): Promise<NotificationPermissionState>;
  reconcileSchedules(
    events: GameEvent[],
    completions: Record<string, string>,
    prefs: UserPreferences,
  ): Promise<{ scheduledCount: number; downgradedToInexact: boolean }>;
  cancelForEvent(eventId: string): Promise<void>;
}

export const webNotificationAdapter: NotificationAdapter = {
  platform: 'web',
  async checkPermissions() {
    const notif =
      typeof Notification === 'undefined'
        ? 'unsupported'
        : Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
            ? 'denied'
            : 'prompt';
    return {
      postNotifications: notif,
      exactAlarm: 'unsupported',
      channelEnabled: notif === 'granted',
    };
  },
  async reconcileSchedules() {
    return { scheduledCount: 0, downgradedToInexact: false };
  },
  async cancelForEvent() {
    // Phase 3 native adapter cancels registered Android alarm by stable 32-bit ID
  },
};
