import type { EventCategory, GameEvent } from '@gacha-calendar/shared';
import { CATEGORY_META_MAP } from '@/config/categories';
import { GAME_META_MAP } from '@/config/games';
import { getBeijingDateParts, parseIsoMs } from '@/services/time';
import type { CategoryReminderPref } from '@/storage/db';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsBeijingLocal(ms: number): string {
  const p = getBeijingDateParts(ms);
  return `${p.year}${pad2(p.month)}${pad2(p.day)}T${pad2(p.hour)}${pad2(p.minute)}${pad2(p.second)}`;
}

function formatIcsUtc(ms: number): string {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`
  );
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function sanitizeUid(id: string): string {
  return id.replace(/[^A-Za-z0-9._:-]/g, '_');
}

/**
 * Folds an iCalendar content line at <= 75 UTF-8 octets per RFC 5545 §3.1.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ' ' + ch;
      currentBytes = 1 + chBytes;
      limit = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.join('\r\n');
}

export function generateIcsCalendar(
  events: GameEvent[],
  reminders: Record<EventCategory, CategoryReminderPref>,
  nowMs: number = Date.now(),
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GachaCalendar//XunXingLi 1.0//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:巡星历 · 二游活动防漏日历',
    'X-WR-TIMEZONE:Asia/Shanghai',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Shanghai',
    'X-LIC-LOCATION:Asia/Shanghai',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  const dtstamp = formatIcsUtc(nowMs);

  for (const event of events) {
    const startMs = parseIsoMs(event.startTime);
    const endMs = parseIsoMs(event.endTime);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !(startMs < endMs)) {
      continue;
    }

    const game = GAME_META_MAP[event.gameId];
    const cat = CATEGORY_META_MAP[event.category];
    const pref = reminders[event.category];

    const summary = `[${game.shortName}·${cat.shortLabel}] ${event.title}`;
    const descParts: string[] = [
      `游戏：${game.name}（${game.groupLabel}）`,
      `类型：${cat.label}`,
    ];
    if (event.notes) descParts.push(`备注：${event.notes}`);
    if (event.category === 'livestream' && event.redeemCodes?.length) {
      descParts.push(`兑换码：${event.redeemCodes.join(' / ')}`);
    }
    if (event.sourceUrl) descParts.push(`官方公告：${event.sourceUrl}`);
    descParts.push('导出自巡星历（北京时间 UTC+8）');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${sanitizeUid(event.id)}@gacha-calendar.local`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;TZID=Asia/Shanghai:${formatIcsBeijingLocal(startMs)}`);
    lines.push(`DTEND;TZID=Asia/Shanghai:${formatIcsBeijingLocal(endMs)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
    lines.push(`CATEGORIES:${escapeIcsText(`${game.shortName},${cat.label}`)}`);
    if (event.sourceUrl && /^https?:\/\//i.test(event.sourceUrl)) {
      lines.push(`URL:${event.sourceUrl}`);
    }

    // VALARM strong reminders per category anchor semantics
    if (!pref || pref.enabled) {
      const leadMinutes = Math.max(5, pref?.leadMinutes ?? cat.defaultLeadMinutes);
      if (event.category === 'maintenance') {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`TRIGGER;RELATED=START:-PT${leadMinutes}M`);
        lines.push(`DESCRIPTION:${escapeIcsText(`${summary} 即将开始停服维护`)}`);
        lines.push('END:VALARM');
      } else if (event.category === 'livestream') {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('TRIGGER;RELATED=START:-PT15M');
        lines.push(`DESCRIPTION:${escapeIcsText(`${summary} 即将开播，留意前瞻兑换码`)}`);
        lines.push('END:VALARM');
      } else {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`TRIGGER;RELATED=END:-PT${leadMinutes}M`);
        lines.push(`DESCRIPTION:${escapeIcsText(`${summary} 即将截止，请尽快完成`)}`);
        lines.push('END:VALARM');

        // Add secondary 2-hour final reminder when primary lead >= 24h
        if (leadMinutes >= 1440) {
          lines.push('BEGIN:VALARM');
          lines.push('ACTION:DISPLAY');
          lines.push('TRIGGER;RELATED=END:-PT120M');
          lines.push(`DESCRIPTION:${escapeIcsText(`最后 2 小时：${summary} 即将截止`)}`);
          lines.push('END:VALARM');
        }
      }
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function downloadIcsFile(
  events: GameEvent[],
  reminders: Record<EventCategory, CategoryReminderPref>,
  filename = 'xunxingli-gacha-events.ics',
): { ok: boolean; count: number } {
  if (events.length === 0) return { ok: false, count: 0 };
  const content = generateIcsCalendar(events, reminders);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, count: events.length };
}
