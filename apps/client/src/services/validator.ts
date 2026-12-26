import type {
  EventCategory,
  EventsPayload,
  GameEvent,
  GameId,
} from '@gacha-calendar/shared';
import { ALL_CATEGORIES } from '@/config/categories';
import { ALL_GAME_IDS } from '@/config/games';
import { isValidIsoWithOffset, parseIsoMs } from './time';

const VALID_GAME_SET = new Set<string>(ALL_GAME_IDS);
const VALID_CATEGORY_SET = new Set<string>(ALL_CATEGORIES);
const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

export type ValidationResult<T> =
  | { ok: true; data: T; warnings: string[] }
  | { ok: false; code: string; message: string; details?: string[] };

export function parseSchemaMajor(version: string): number | null {
  const m = SEMVER_REGEX.exec(version.trim());
  if (!m) return null;
  return Number.parseInt(m[1], 10);
}

/**
 * Validates and sanitizes an incoming remote EventsPayload per COLLAB.md §4.4:
 * - Enforces schemaVersion major === 1 (forward-compatible: ignores unknown fields on 1.x)
 * - Validates explicit timezone offset ISO 8601 dates and strict startTime < endTime
 * - Validates unique IDs, valid enums, livestream-only redeemCodes
 * - Strips remote isCompleted / isManual so remote never overwrites local state
 */
export function validateEventsPayload(raw: unknown): ValidationResult<EventsPayload> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      code: 'INVALID_ROOT',
      message: '数据格式无效：顶层必须为 JSON 对象。',
    };
  }

  const obj = raw as Record<string, unknown>;
  if (typeof obj.schemaVersion !== 'string') {
    return {
      ok: false,
      code: 'MISSING_SCHEMA_VERSION',
      message: '缺少有效的 schemaVersion 字段。',
    };
  }

  const major = parseSchemaMajor(obj.schemaVersion);
  if (major === null) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
      message: `schemaVersion "${obj.schemaVersion}" 不是合法的语义版本号。`,
    };
  }
  if (major !== 1) {
    return {
      ok: false,
      code: 'UNSUPPORTED_MAJOR_VERSION',
      message: `不支持的契约主版本 ${obj.schemaVersion}（当前客户端仅支持 1.x）。`,
    };
  }

  if (typeof obj.generatedAt !== 'string' || !isValidIsoWithOffset(obj.generatedAt)) {
    return {
      ok: false,
      code: 'INVALID_GENERATED_AT',
      message: 'generatedAt 必须为携带时区偏移的有效 ISO 8601 时间。',
    };
  }

  if (!Array.isArray(obj.events)) {
    return {
      ok: false,
      code: 'INVALID_EVENTS_ARRAY',
      message: 'events 字段必须为数组。',
    };
  }

  const seenIds = new Set<string>();
  const sanitizedEvents: GameEvent[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  obj.events.forEach((item, index) => {
    const label = `events[${index}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`${label}: 必须为对象`);
      return;
    }
    const e = item as Record<string, unknown>;

    if (typeof e.id !== 'string' || !e.id.trim()) {
      errors.push(`${label}: id 必须为非空字符串`);
      return;
    }
    const id = e.id.trim();
    if (seenIds.has(id)) {
      errors.push(`${label}: 存在重复 id "${id}"`);
      return;
    }
    seenIds.add(id);

    if (typeof e.gameId !== 'string' || !VALID_GAME_SET.has(e.gameId)) {
      errors.push(`${label} (${id}): 未知 gameId "${String(e.gameId)}"`);
      return;
    }

    if (typeof e.title !== 'string' || !e.title.trim()) {
      errors.push(`${label} (${id}): title 必须为非空字符串`);
      return;
    }

    if (typeof e.category !== 'string' || !VALID_CATEGORY_SET.has(e.category)) {
      errors.push(`${label} (${id}): 未知 category "${String(e.category)}"`);
      return;
    }

    if (typeof e.startTime !== 'string' || !isValidIsoWithOffset(e.startTime)) {
      errors.push(`${label} (${id}): startTime 必须带明确时区偏移`);
      return;
    }
    if (typeof e.endTime !== 'string' || !isValidIsoWithOffset(e.endTime)) {
      errors.push(`${label} (${id}): endTime 必须带明确时区偏移`);
      return;
    }

    const startMs = parseIsoMs(e.startTime);
    const endMs = parseIsoMs(e.endTime);
    if (!(startMs < endMs)) {
      errors.push(`${label} (${id}): 必须满足 startTime < endTime`);
      return;
    }

    let redeemCodes: string[] | undefined;
    if (e.redeemCodes !== undefined) {
      if (e.category !== 'livestream') {
        errors.push(`${label} (${id}): 非 livestream 事件不允许包含 redeemCodes`);
        return;
      }
      if (
        !Array.isArray(e.redeemCodes) ||
        !e.redeemCodes.every((c) => typeof c === 'string' && c.trim().length > 0)
      ) {
        errors.push(`${label} (${id}): redeemCodes 必须为非空字符串数组`);
        return;
      }
      redeemCodes = e.redeemCodes.map((c) => c.trim());
    }

    if (e.sourceUrl !== undefined && typeof e.sourceUrl !== 'string') {
      errors.push(`${label} (${id}): sourceUrl 必须为字符串`);
      return;
    }
    if (e.bannerUrl !== undefined && typeof e.bannerUrl !== 'string') {
      errors.push(`${label} (${id}): bannerUrl 必须为字符串`);
      return;
    }
    if (e.notes !== undefined && typeof e.notes !== 'string') {
      errors.push(`${label} (${id}): notes 必须为字符串`);
      return;
    }

    if (e.isCompleted !== undefined || e.isManual !== undefined) {
      warnings.push(`${label} (${id}): 已忽略远端附带的本地状态字段`);
    }

    const cleanEvent: GameEvent = {
      id,
      gameId: e.gameId as GameId,
      title: e.title.trim(),
      category: e.category as EventCategory,
      startTime: e.startTime,
      endTime: e.endTime,
      ...(e.sourceUrl ? { sourceUrl: e.sourceUrl.trim() } : {}),
      ...(e.bannerUrl ? { bannerUrl: e.bannerUrl.trim() } : {}),
      ...(redeemCodes && redeemCodes.length > 0 ? { redeemCodes } : {}),
      ...(e.notes ? { notes: e.notes.trim() } : {}),
    };

    sanitizedEvents.push(cleanEvent);
  });

  if (errors.length > 0) {
    return {
      ok: false,
      code: 'EVENT_SCHEMA_ERROR',
      message: `活动数据校验失败（共 ${errors.length} 处错误），已拒绝覆盖现有缓存。`,
      details: errors.slice(0, 8),
    };
  }

  return {
    ok: true,
    warnings,
    data: {
      schemaVersion: obj.schemaVersion.trim(),
      generatedAt: obj.generatedAt,
      events: sanitizedEvents,
    },
  };
}

export interface ManualEventInput {
  id?: string;
  gameId: GameId;
  title: string;
  category: EventCategory;
  startTime: string;
  endTime: string;
  sourceUrl?: string;
  notes?: string;
  redeemCodes?: string[];
}

export function validateManualEventInput(
  input: ManualEventInput,
): ValidationResult<GameEvent> {
  if (!VALID_GAME_SET.has(input.gameId)) {
    return { ok: false, code: 'INVALID_GAME', message: '请选择有效的游戏。' };
  }
  if (!VALID_CATEGORY_SET.has(input.category)) {
    return { ok: false, code: 'INVALID_CATEGORY', message: '请选择有效的事件类型。' };
  }
  const title = input.title.trim();
  if (!title) {
    return { ok: false, code: 'EMPTY_TITLE', message: '请填写活动标题。' };
  }
  if (!isValidIsoWithOffset(input.startTime) || !isValidIsoWithOffset(input.endTime)) {
    return { ok: false, code: 'INVALID_TIME', message: '请填写有效的开始与结束时间（UTC+8）。' };
  }
  if (!(parseIsoMs(input.startTime) < parseIsoMs(input.endTime))) {
    return { ok: false, code: 'INVALID_RANGE', message: '结束时间必须晚于开始时间。' };
  }

  const cleanedCodes =
    input.category === 'livestream' && input.redeemCodes
      ? input.redeemCodes.map((c) => c.trim()).filter(Boolean)
      : undefined;

  const id =
    input.id && input.id.startsWith('manual:')
      ? input.id
      : `manual:${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`;

  return {
    ok: true,
    warnings: [],
    data: {
      id,
      gameId: input.gameId,
      title,
      category: input.category,
      startTime: input.startTime,
      endTime: input.endTime,
      ...(input.sourceUrl?.trim() ? { sourceUrl: input.sourceUrl.trim() } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      ...(cleanedCodes && cleanedCodes.length > 0 ? { redeemCodes: cleanedCodes } : {}),
      isManual: true,
    },
  };
}
