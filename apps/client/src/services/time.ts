import type { GameEvent } from '@gacha-calendar/shared';

export const MS_MINUTE = 60 * 1000;
export const MS_HOUR = 60 * MS_MINUTE;
export const MS_DAY = 24 * MS_HOUR;
export const SHANGHAI_OFFSET_MS = 8 * MS_HOUR;

const ISO_WITH_TZ_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export type EventPhase = 'upcoming' | 'active' | 'expired';
export type UrgencyLevel = 'critical' | 'soon' | 'normal' | 'none';

export interface EventTiming {
  startMs: number;
  endMs: number;
  phase: EventPhase;
  urgency: UrgencyLevel;
  remainingMs: number;
  countdownLabel: string;
  hasRedeemArchive: boolean;
  isEstimatedEnd: boolean;
}

export function isValidIsoWithOffset(value: string): boolean {
  if (!ISO_WITH_TZ_REGEX.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

export function parseIsoMs(iso: string): number {
  return Date.parse(iso);
}

/**
 * Returns the UTC epoch ms corresponding to 00:00:00+08:00 of the Beijing calendar day
 * containing `ms`. China Standard Time has no DST, so fixed +08:00 arithmetic is exact.
 */
export function getBeijingDayStartMs(ms: number): number {
  const shifted = ms + SHANGHAI_OFFSET_MS;
  const dayIndex = Math.floor(shifted / MS_DAY);
  return dayIndex * MS_DAY - SHANGHAI_OFFSET_MS;
}

export function getBeijingDateParts(ms: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIndex: number;
  weekdayLabel: string;
} {
  const d = new Date(ms + SHANGHAI_OFFSET_MS);
  const weekdayIndex = d.getUTCDay();
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekdayIndex,
    weekdayLabel: WEEKDAYS_ZH[weekdayIndex],
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatBeijingShort(ms: number): string {
  const p = getBeijingDateParts(ms);
  return `${pad2(p.month)}/${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function formatBeijingFull(ms: number): string {
  const p = getBeijingDateParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function formatBeijingClock(ms: number): string {
  const p = getBeijingDateParts(ms);
  return `${pad2(p.month)}/${pad2(p.day)} ${p.weekdayLabel} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`;
}

export function formatBeijingIso(ms: number): string {
  const p = getBeijingDateParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}+08:00`;
}

export function toBeijingInputValue(iso: string): string {
  const ms = parseIsoMs(iso);
  if (!Number.isFinite(ms)) return '';
  const p = getBeijingDateParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * Interprets a `YYYY-MM-DDTHH:mm` HTML datetime-local value strictly as Beijing time (+08:00),
 * regardless of the user's device timezone.
 */
export function fromBeijingInputValue(localInput: string): string {
  const trimmed = localInput.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return '';
  }
  return `${trimmed}:00+08:00`;
}

export function formatDurationZh(ms: number): string {
  if (ms <= 0) return '不足 1 分钟';
  const totalMinutes = Math.ceil(ms / MS_MINUTE);
  if (totalMinutes < 60) {
    return `${totalMinutes} 分钟`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours} 小时 ${remMinutes} 分` : `${totalHours} 小时`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (days >= 14) {
    return `${days} 天`;
  }
  return remHours > 0 ? `${days} 天 ${remHours} 小时` : `${days} 天`;
}

/**
 * Evaluates event lifecycle under strict [startTime, endTime) half-open semantics.
 * Compares absolute epoch timestamps so results are identical in any OS timezone.
 */
export function computeEventTiming(
  event: GameEvent,
  nowMs: number,
  isCompleted: boolean,
): EventTiming {
  const startMs = parseIsoMs(event.startTime);
  const endMs = parseIsoMs(event.endTime);

  let phase: EventPhase;
  if (nowMs < startMs) {
    phase = 'upcoming';
  } else if (nowMs < endMs) {
    phase = 'active';
  } else {
    phase = 'expired';
  }

  const hasRedeemArchive =
    event.category === 'livestream' && (event.redeemCodes?.length ?? 0) > 0;
  const isEstimatedEnd =
    event.category === 'maintenance' &&
    Boolean(event.notes && event.notes.includes('预计'));

  let remainingMs = 0;
  let countdownLabel = '已结束';

  if (phase === 'upcoming') {
    remainingMs = startMs - nowMs;
    countdownLabel =
      event.category === 'maintenance'
        ? `${formatDurationZh(remainingMs)}后停服`
        : `${formatDurationZh(remainingMs)}后开始`;
  } else if (phase === 'active') {
    remainingMs = endMs - nowMs;
    if (event.category === 'maintenance') {
      countdownLabel = isEstimatedEnd
        ? `维护中 · 预计剩 ${formatDurationZh(remainingMs)}`
        : `维护中 · 剩 ${formatDurationZh(remainingMs)}`;
    } else if (event.category === 'livestream') {
      countdownLabel = `直播中 · 剩 ${formatDurationZh(remainingMs)}`;
    } else {
      countdownLabel = `剩 ${formatDurationZh(remainingMs)}`;
    }
  } else if (hasRedeemArchive) {
    countdownLabel = '直播已结束 · 兑换码可查阅';
  }

  let urgency: UrgencyLevel = 'none';
  if (!isCompleted) {
    if (event.category === 'maintenance' && phase === 'upcoming') {
      if (remainingMs <= 24 * MS_HOUR) urgency = 'critical';
      else if (remainingMs <= 72 * MS_HOUR) urgency = 'soon';
      else urgency = 'normal';
    } else if (phase === 'active') {
      if (remainingMs <= 24 * MS_HOUR) urgency = 'critical';
      else if (remainingMs <= 72 * MS_HOUR) urgency = 'soon';
      else urgency = 'normal';
    } else if (phase === 'upcoming') {
      urgency = 'normal';
    }
  }

  return {
    startMs,
    endMs,
    phase,
    urgency,
    remainingMs,
    countdownLabel,
    hasRedeemArchive,
    isEstimatedEnd,
  };
}
