import type { EventCategory, GameEvent, GameId } from '@gacha-calendar/shared';
import { CATEGORY_META_MAP } from '@/config/categories';
import { GAME_META_MAP } from '@/config/games';
import { computeEventTiming, formatBeijingShort, MS_HOUR, MS_MINUTE } from './time';

export type NotificationChannelId = 'gacha_normal' | 'gacha_urgent' | 'gacha_redeem';

export interface NotificationChannelSpec {
  id: NotificationChannelId;
  name: string;
  description: string;
  importance: 3 | 5;
  visibility: 1;
  vibration: boolean;
}

export const NOTIFICATION_CHANNELS: readonly NotificationChannelSpec[] = [
  {
    id: 'gacha_normal',
    name: '普通活动提醒',
    description: '常规限时活动、卡池与周期玩法的提前提醒',
    importance: 3,
    visibility: 1,
    vibration: true,
  },
  {
    id: 'gacha_urgent',
    name: '紧急截止与停服提醒',
    description: '24 小时内截止活动、延期商店截止及停服维护提醒',
    importance: 5,
    visibility: 1,
    vibration: true,
  },
  {
    id: 'gacha_redeem',
    name: '前瞻兑换码速达',
    description: '检测到新前瞻兑换码时的高优先级提醒',
    importance: 5,
    visibility: 1,
    vibration: true,
  },
] as const;

export interface ReminderRuleMap {
  [k: string]: { enabled: boolean; leadMinutes: number };
}

export interface PlannedReminder {
  logicalKey: string;
  eventIds: string[];
  channelId: NotificationChannelId;
  triggerAtMs: number;
  title: string;
  body: string;
  /** True only for critical milestones (<=24h, maintenance start, redeem codes) */
  allowWhileIdle: boolean;
  isCoalesced: boolean;
}

export interface ScheduledLedgerEntry {
  logicalKey: string;
  notificationId: number;
  eventIds: string[];
  channelId: NotificationChannelId;
  triggerAtMs: number;
  title: string;
  body: string;
  allowWhileIdle: boolean;
  exactUsed: boolean;
  status: 'scheduled' | 'delivered';
  scheduledAtMs: number;
  deliveredAtMs?: number;
}

export interface ReminderPersistedState {
  idMap: Record<string, number>;
  ledger: Record<string, ScheduledLedgerEntry>;
  deliveredRedeemKeys: Record<string, number>;
  /** Idempotent delivery dedup ledger keyed by `${logicalKey}@${triggerAtMs}` */
  deliveredKeys: Record<string, number>;
  lastReconciledAt: string | null;
  degradedToInexact: boolean;
  degradeReason: string | null;
}

export function createEmptyReminderState(): ReminderPersistedState {
  return {
    idMap: {},
    ledger: {},
    deliveredRedeemKeys: {},
    deliveredKeys: {},
    lastReconciledAt: null,
    degradedToInexact: false,
    degradeReason: null,
  };
}

export function buildDeliveryDedupKey(logicalKey: string, triggerAtMs: number): string {
  return `${logicalKey}@${triggerAtMs}`;
}

const ID_MIN = 100_000;
const ID_RANGE = 1_900_000_000; // Fits safely in Android signed 32-bit positive int

function fnv1a32(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Allocates a persistent, collision-free positive 32-bit Android notification ID
 * for any logical reminder key.
 */
export function allocateNotificationId(
  logicalKey: string,
  idMap: Record<string, number>,
): { id: number; updatedMap: Record<string, number> } {
  const existing = idMap[logicalKey];
  if (typeof existing === 'number' && Number.isInteger(existing) && existing >= ID_MIN) {
    return { id: existing, updatedMap: idMap };
  }

  const usedIds = new Set<number>(Object.values(idMap));
  let candidate = ID_MIN + (fnv1a32(logicalKey) % ID_RANGE);
  while (usedIds.has(candidate)) {
    candidate = candidate + 1 >= ID_MIN + ID_RANGE ? ID_MIN : candidate + 1;
  }

  return {
    id: candidate,
    updatedMap: { ...idMap, [logicalKey]: candidate },
  };
}

interface RawCandidate {
  logicalKey: string;
  eventId: string;
  gameShortName: string;
  eventTitle: string;
  channelId: NotificationChannelId;
  triggerAtMs: number;
  title: string;
  body: string;
  allowWhileIdle: boolean;
  isRedeemImmediate: boolean;
}

const COALESCE_WINDOW_MS = 5 * MS_MINUTE;

/**
 * Builds the deterministic set of future notifications to be scheduled.
 * - Honors [startTime, endTime) half-open bounds & UTC absolute timestamps.
 * - Never suppresses `shop` when paired `event` is completed/expired.
 * - Maintenance anchors strictly to `startTime`; livestream never schedules fake endTime expiry.
 * - Coalesces >=2 non-redeem reminders falling within the same 5-minute window on the same channel.
 */
export function buildReminderPlan(params: {
  events: GameEvent[];
  subscribedGames: readonly GameId[];
  completions: Record<string, string>;
  reminders: Record<EventCategory, { enabled: boolean; leadMinutes: number }>;
  deliveredRedeemKeys: Record<string, number>;
  nowMs: number;
}): PlannedReminder[] {
  const {
    events,
    subscribedGames,
    completions,
    reminders,
    deliveredRedeemKeys,
    nowMs,
  } = params;
  const subSet = new Set<GameId>(subscribedGames);
  const candidates: RawCandidate[] = [];

  for (const event of events) {
    if (!subSet.has(event.gameId)) continue;
    if (completions[event.id]) continue;

    const rule = reminders[event.category];
    if (!rule || !rule.enabled) continue;

    const timing = computeEventTiming(event, nowMs, false);
    const game = GAME_META_MAP[event.gameId];
    const cat = CATEGORY_META_MAP[event.category];

    // 1. Livestream: immediate alert for newly discovered redeemCodes; optional pre-start reminder.
    //    NEVER schedule a fake code-expiry alarm at livestream endTime (REVIEW.md §1 & §4).
    if (event.category === 'livestream') {
      if (event.redeemCodes && event.redeemCodes.length > 0) {
        const sortedCodes = [...event.redeemCodes].sort();
        const codeKey = `${event.id}::redeem::${sortedCodes.join('|')}`;
        // Alert only once per unique code set if broadcast started within last 48h or hasn't ended
        const withinRecentWindow = nowMs - timing.endMs <= 48 * MS_HOUR;
        if (!deliveredRedeemKeys[codeKey] && withinRecentWindow) {
          candidates.push({
            logicalKey: codeKey,
            eventId: event.id,
            gameShortName: game.shortName,
            eventTitle: event.title,
            channelId: 'gacha_redeem',
            triggerAtMs: nowMs + 3_000,
            title: `[${game.shortName}] 发现前瞻兑换码（共 ${sortedCodes.length} 个）`,
            body: `${sortedCodes.join(' / ')}${event.notes ? ` · ${event.notes}` : ''}`,
            allowWhileIdle: true,
            isRedeemImmediate: true,
          });
        }
      }
      if (timing.startMs > nowMs && rule.leadMinutes > 0) {
        const triggerAtMs = timing.startMs - rule.leadMinutes * MS_MINUTE;
        if (triggerAtMs > nowMs) {
          candidates.push({
            logicalKey: `${event.id}::livestream_start::${rule.leadMinutes}`,
            eventId: event.id,
            gameShortName: game.shortName,
            eventTitle: event.title,
            channelId: 'gacha_normal',
            triggerAtMs,
            title: `[${game.shortName}] 前瞻直播即将开始`,
            body: `${event.title}（${formatBeijingShort(timing.startMs)} UTC+8）`,
            allowWhileIdle: false,
            isRedeemImmediate: false,
          });
        }
      }
      continue;
    }

    // Skip already expired non-livestream events
    if (timing.phase === 'expired') continue;

    // 2. Maintenance: anchor strictly to startTime (never relies on estimated endTime)
    if (event.category === 'maintenance') {
      if (timing.startMs <= nowMs) continue;
      const leadMin = Math.max(5, rule.leadMinutes);
      const triggerAtMs = timing.startMs - leadMin * MS_MINUTE;
      if (triggerAtMs <= nowMs) continue;

      candidates.push({
        logicalKey: `${event.id}::start::${leadMin}`,
        eventId: event.id,
        gameShortName: game.shortName,
        eventTitle: event.title,
        channelId: 'gacha_urgent',
        triggerAtMs,
        title: `[${game.shortName}] 即将停服维护`,
        body: `${event.title} 将于 ${formatBeijingShort(timing.startMs)}（UTC+8）开始维护，请提前清体力。`,
        allowWhileIdle: leadMin <= 120,
        isRedeemImmediate: false,
      });
      continue;
    }

    // 3. Standard deadline events: gacha / event / shop / endgame
    const leadMin = Math.max(5, rule.leadMinutes);
    const triggerAtMs = timing.endMs - leadMin * MS_MINUTE;
    if (triggerAtMs <= nowMs) continue;

    const isCriticalLead = leadMin <= 24 * 60;
    const channelId: NotificationChannelId =
      isCriticalLead || event.category === 'shop' ? 'gacha_urgent' : 'gacha_normal';

    candidates.push({
      logicalKey: `${event.id}::end::${leadMin}`,
      eventId: event.id,
      gameShortName: game.shortName,
      eventTitle: event.title,
      channelId,
      triggerAtMs,
      title: `[${game.shortName}·${cat.shortLabel}] 即将截止`,
      body: `${event.title} 将于 ${formatBeijingShort(timing.endMs)}（UTC+8）截止。`,
      allowWhileIdle: isCriticalLead,
      isRedeemImmediate: false,
    });
  }

  // Coalesce nearby non-redeem reminders in the same 5-minute bucket on the same channel
  const finalPlan: PlannedReminder[] = [];
  const buckets = new Map<string, RawCandidate[]>();

  for (const c of candidates) {
    if (c.isRedeemImmediate) {
      finalPlan.push({
        logicalKey: c.logicalKey,
        eventIds: [c.eventId],
        channelId: c.channelId,
        triggerAtMs: c.triggerAtMs,
        title: c.title,
        body: c.body,
        allowWhileIdle: c.allowWhileIdle,
        isCoalesced: false,
      });
      continue;
    }
    const bucketIdx = Math.floor(c.triggerAtMs / COALESCE_WINDOW_MS);
    const bucketKey = `${c.channelId}::${bucketIdx}`;
    const arr = buckets.get(bucketKey) ?? [];
    arr.push(c);
    buckets.set(bucketKey, arr);
  }

  for (const [bucketKey, group] of buckets.entries()) {
    group.sort((a, b) => a.logicalKey.localeCompare(b.logicalKey));
    if (group.length === 1) {
      const c = group[0];
      finalPlan.push({
        logicalKey: c.logicalKey,
        eventIds: [c.eventId],
        channelId: c.channelId,
        triggerAtMs: c.triggerAtMs,
        title: c.title,
        body: c.body,
        allowWhileIdle: c.allowWhileIdle,
        isCoalesced: false,
      });
    } else {
      const earliestMs = Math.min(...group.map((g) => g.triggerAtMs));
      const memberKeys = group.map((g) => g.logicalKey).join('+');
      const allowWhileIdle = group.some((g) => g.allowWhileIdle);
      const previewTitles = group
        .slice(0, 2)
        .map((g) => `${g.gameShortName}「${g.eventTitle}」`)
        .join('、');
      finalPlan.push({
        logicalKey: `coalesced::${bucketKey}::${memberKeys}`,
        eventIds: Array.from(new Set(group.map((g) => g.eventId))),
        channelId: group[0].channelId,
        triggerAtMs: earliestMs,
        title: `巡星历提醒：${group.length} 项活动临近节点`,
        body: `${previewTitles}${group.length > 2 ? ` 等 ${group.length} 项` : ''}（${formatBeijingShort(earliestMs)} UTC+8）`,
        allowWhileIdle,
        isCoalesced: true,
      });
    }
  }

  return finalPlan.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
}

export interface ScheduleDiff {
  toCancel: ScheduledLedgerEntry[];
  toSchedule: PlannedReminder[];
  unchanged: ScheduledLedgerEntry[];
}

/**
 * Computes minimal diff between current ledger and desired plan.
 * - Unchanged items remain untouched (repeated syncs of same snapshot add 0 notifications).
 * - Rescheduled items appear in BOTH toCancel (old) and toSchedule (new), canceled before re-adding.
 * - Completed / removed / expired items appear in toCancel only.
 */
export function computeScheduleDiff(
  currentLedger: Record<string, ScheduledLedgerEntry>,
  desiredPlan: PlannedReminder[],
  wantExact: boolean,
): ScheduleDiff {
  const desiredMap = new Map<string, PlannedReminder>();
  for (const p of desiredPlan) {
    desiredMap.set(p.logicalKey, p);
  }

  const toCancel: ScheduledLedgerEntry[] = [];
  const toSchedule: PlannedReminder[] = [];
  const unchanged: ScheduledLedgerEntry[] = [];

  for (const entry of Object.values(currentLedger)) {
    const desired = desiredMap.get(entry.logicalKey);
    if (!desired) {
      toCancel.push(entry);
      continue;
    }

    const desiredExactUsed = wantExact && desired.allowWhileIdle;
    const isSame =
      entry.status === 'scheduled' &&
      entry.triggerAtMs === desired.triggerAtMs &&
      entry.title === desired.title &&
      entry.body === desired.body &&
      entry.channelId === desired.channelId &&
      entry.allowWhileIdle === desired.allowWhileIdle &&
      entry.exactUsed === desiredExactUsed;

    if (isSame) {
      unchanged.push(entry);
    } else {
      toCancel.push(entry);
      toSchedule.push(desired);
    }
  }

  for (const desired of desiredPlan) {
    if (!currentLedger[desired.logicalKey]) {
      toSchedule.push(desired);
    }
  }

  return { toCancel, toSchedule, unchanged };
}
