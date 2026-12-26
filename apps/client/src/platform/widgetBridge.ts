import { Preferences } from '@capacitor/preferences';
import type { GameEvent, GameId } from '@gacha-calendar/shared';
import { GAME_META_MAP } from '@/config/games';
import { computeEventTiming, formatBeijingIso } from '@/services/time';

export const WIDGET_PREFS_KEY = 'gacha_widget_snapshot_v1';

export interface WidgetEventSummary {
  id: string;
  gameId: GameId;
  gameName: string;
  category: GameEvent['category'];
  title: string;
  startTime: string;
  endTime: string;
  urgency: string;
  countdownLabel: string;
}

export interface WidgetSnapshotPayload {
  schemaVersion: '1.0.0';
  updatedAt: string;
  urgentCount: number;
  criticalCount: number;
  activeCount: number;
  topEvents: WidgetEventSummary[];
  redeemCodes: Array<{ gameName: string; code: string; notes?: string }>;
}

export function buildWidgetSnapshotPayload(
  events: GameEvent[],
  subscribedGames: readonly GameId[],
  completions: Record<string, string>,
  nowMs: number = Date.now(),
): WidgetSnapshotPayload {
  const subSet = new Set<GameId>(subscribedGames);
  const activeItems: Array<{ event: GameEvent; timing: ReturnType<typeof computeEventTiming> }> = [];
  const redeemCodes: Array<{ gameName: string; code: string; notes?: string }> = [];

  for (const ev of events) {
    if (!subSet.has(ev.gameId)) continue;
    const isCompleted = Boolean(completions[ev.id]);
    const timing = computeEventTiming(ev, nowMs, isCompleted);

    if (timing.hasRedeemArchive && ev.redeemCodes) {
      const g = GAME_META_MAP[ev.gameId];
      for (const code of ev.redeemCodes) {
        redeemCodes.push({ gameName: g.shortName, code, notes: ev.notes });
      }
    }

    if (!isCompleted && timing.phase !== 'expired') {
      activeItems.push({ event: ev, timing });
    }
  }

  activeItems.sort((a, b) => {
    const rank = (u: string) => (u === 'critical' ? 0 : u === 'soon' ? 1 : 2);
    const ra = rank(a.timing.urgency);
    const rb = rank(b.timing.urgency);
    if (ra !== rb) return ra - rb;
    return a.timing.remainingMs - b.timing.remainingMs;
  });

  const criticalCount = activeItems.filter((i) => i.timing.urgency === 'critical').length;
  const urgentCount = activeItems.filter(
    (i) => i.timing.urgency === 'critical' || i.timing.urgency === 'soon',
  ).length;

  return {
    schemaVersion: '1.0.0',
    updatedAt: formatBeijingIso(nowMs),
    urgentCount,
    criticalCount,
    activeCount: activeItems.length,
    topEvents: activeItems.slice(0, 5).map(({ event, timing }) => ({
      id: event.id,
      gameId: event.gameId,
      gameName: GAME_META_MAP[event.gameId].shortName,
      category: event.category,
      title: event.title,
      startTime: event.startTime,
      endTime: event.endTime,
      urgency: timing.urgency,
      countdownLabel: timing.countdownLabel,
    })),
    redeemCodes: redeemCodes.slice(0, 6),
  };
}

/**
 * Publishes compact widget snapshot into Capacitor Preferences (Android SharedPreferences
 * `CapacitorStorage` key `gacha_widget_snapshot_v1`), readable directly by native AppWidgetProvider.
 */
export async function publishWidgetSnapshot(
  events: GameEvent[],
  subscribedGames: readonly GameId[],
  completions: Record<string, string>,
  nowMs: number = Date.now(),
): Promise<WidgetSnapshotPayload> {
  const payload = buildWidgetSnapshotPayload(events, subscribedGames, completions, nowMs);
  const serialized = JSON.stringify(payload);
  try {
    await Preferences.set({ key: WIDGET_PREFS_KEY, value: serialized });
  } catch {
    try {
      localStorage.setItem(WIDGET_PREFS_KEY, serialized);
    } catch {
      // Ignore quota errors
    }
  }
  return payload;
}

export async function readWidgetSnapshot(): Promise<WidgetSnapshotPayload | null> {
  try {
    const { value } = await Preferences.get({ key: WIDGET_PREFS_KEY });
    if (value) return JSON.parse(value) as WidgetSnapshotPayload;
  } catch {
    // Fallback to localStorage
  }
  try {
    const raw = localStorage.getItem(WIDGET_PREFS_KEY);
    return raw ? (JSON.parse(raw) as WidgetSnapshotPayload) : null;
  } catch {
    return null;
  }
}
