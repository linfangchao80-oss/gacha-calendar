import type { EventCategory, EventsPayload, GameEvent, GameId } from '@gacha-calendar/shared';
import { CATEGORIES_REGISTRY } from '@/config/categories';
import { ALL_GAME_IDS } from '@/config/games';
import { formatBeijingIso, parseIsoMs } from '@/services/time';
import { validateManualEventInput } from '@/services/validator';
import { createDefaultWebhookConfig, type WebhookConfig } from '@/services/webhook';
import type { WebDavConfig } from './syncProvider';

export type ThemeMode = 'light' | 'dark' | 'oled';

export interface CategoryReminderPref {
  enabled: boolean;
  leadMinutes: number;
}

export interface UserPreferences {
  theme: ThemeMode;
  subscribedGames: GameId[];
  remoteDataUrl: string;
  exactAlarmEnabled: boolean;
  reminders: Record<EventCategory, CategoryReminderPref>;
  webhook: WebhookConfig;
  webdav: WebDavConfig;
  devSampleMode: boolean;
}

export interface StoredSnapshot {
  key: 'remote';
  payload: EventsPayload;
  fetchedAt: string;
  sourceLabel: string;
}

export interface CompletionRecord {
  eventId: string;
  completedAt: string;
}

const DB_NAME = 'gacha-calendar-db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const STORE_MANUAL = 'manualEvents';
const STORE_COMPLETIONS = 'completions';
const STORE_PREFS = 'preferences';
const FALLBACK_PREFIX = 'gacha_calendar_fallback_v1:';

export function createDefaultPreferences(): UserPreferences {
  const reminders = CATEGORIES_REGISTRY.reduce(
    (acc, cat) => {
      acc[cat.id] = {
        enabled: true,
        leadMinutes: cat.defaultLeadMinutes,
      };
      return acc;
    },
    {} as Record<EventCategory, CategoryReminderPref>,
  );

  return {
    theme: 'dark',
    subscribedGames: [...ALL_GAME_IDS],
    remoteDataUrl: '',
    exactAlarmEnabled: true,
    reminders,
    webhook: createDefaultWebhookConfig(),
    webdav: {
      enabled: false,
      endpoint: '',
      username: '',
      remotePath: '/gacha-calendar/backup.json',
    },
    devSampleMode: false,
  };
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_MANUAL)) {
          db.createObjectStore(STORE_MANUAL, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_COMPLETIONS)) {
          db.createObjectStore(STORE_COMPLETIONS, { keyPath: 'eventId' });
        }
        if (!db.objectStoreNames.contains(STORE_PREFS)) {
          db.createObjectStore(STORE_PREFS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readFallback<T>(key: string, defaultVal: T): T {
  try {
    const raw = localStorage.getItem(FALLBACK_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : defaultVal;
  } catch {
    return defaultVal;
  }
}

function writeFallback(key: string, val: unknown): void {
  try {
    localStorage.setItem(FALLBACK_PREFIX + key, JSON.stringify(val));
  } catch {
    // Ignore quota errors
  }
}

export async function loadSnapshot(): Promise<StoredSnapshot | null> {
  const db = await openDb();
  if (!db) return readFallback<StoredSnapshot | null>(STORE_SNAPSHOTS, null);

  const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
  const res = await reqToPromise(tx.objectStore(STORE_SNAPSHOTS).get('remote'));
  return (res as StoredSnapshot | undefined) ?? null;
}

export type SaveSnapshotResult =
  | { applied: true; snapshot: StoredSnapshot }
  | { applied: false; reason: 'OLDER_SNAPSHOT'; currentGeneratedAt: string };

export async function saveSnapshotAtomic(
  payload: EventsPayload,
  sourceLabel: string,
  options?: { allowOlder?: boolean },
): Promise<SaveSnapshotResult> {
  const nowIso = formatBeijingIso(Date.now());
  const incomingMs = parseIsoMs(payload.generatedAt);
  const nextRecord: StoredSnapshot = {
    key: 'remote',
    payload,
    fetchedAt: nowIso,
    sourceLabel,
  };

  const db = await openDb();
  if (!db) {
    const existing = readFallback<StoredSnapshot | null>(STORE_SNAPSHOTS, null);
    if (
      existing &&
      !options?.allowOlder &&
      incomingMs < parseIsoMs(existing.payload.generatedAt)
    ) {
      return {
        applied: false,
        reason: 'OLDER_SNAPSHOT',
        currentGeneratedAt: existing.payload.generatedAt,
      };
    }
    writeFallback(STORE_SNAPSHOTS, nextRecord);
    return { applied: true, snapshot: nextRecord };
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    const getReq = store.get('remote');

    let result: SaveSnapshotResult = { applied: true, snapshot: nextRecord };

    getReq.onsuccess = () => {
      const existing = getReq.result as StoredSnapshot | undefined;
      if (
        existing &&
        !options?.allowOlder &&
        incomingMs < parseIsoMs(existing.payload.generatedAt)
      ) {
        result = {
          applied: false,
          reason: 'OLDER_SNAPSHOT',
          currentGeneratedAt: existing.payload.generatedAt,
        };
        return;
      }
      store.put(nextRecord);
    };

    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 写入快照失败'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务中止'));
  });
}

export async function clearRemoteSnapshot(): Promise<void> {
  const db = await openDb();
  if (!db) {
    localStorage.removeItem(FALLBACK_PREFIX + STORE_SNAPSHOTS);
    return;
  }
  const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
  tx.objectStore(STORE_SNAPSHOTS).delete('remote');
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadManualEvents(): Promise<GameEvent[]> {
  const db = await openDb();
  if (!db) return readFallback<GameEvent[]>(STORE_MANUAL, []);
  const tx = db.transaction(STORE_MANUAL, 'readonly');
  const res = await reqToPromise(tx.objectStore(STORE_MANUAL).getAll());
  return (res as GameEvent[]) ?? [];
}

export async function upsertManualEvent(event: GameEvent): Promise<void> {
  const record: GameEvent = { ...event, isManual: true };
  const db = await openDb();
  if (!db) {
    const list = readFallback<GameEvent[]>(STORE_MANUAL, []);
    const idx = list.findIndex((e) => e.id === record.id);
    if (idx >= 0) list[idx] = record;
    else list.push(record);
    writeFallback(STORE_MANUAL, list);
    return;
  }
  const tx = db.transaction(STORE_MANUAL, 'readwrite');
  tx.objectStore(STORE_MANUAL).put(record);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteManualEvent(eventId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const list = readFallback<GameEvent[]>(STORE_MANUAL, []).filter(
      (e) => e.id !== eventId,
    );
    writeFallback(STORE_MANUAL, list);
    return;
  }
  const tx = db.transaction(STORE_MANUAL, 'readwrite');
  tx.objectStore(STORE_MANUAL).delete(eventId);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadCompletions(): Promise<Record<string, string>> {
  const db = await openDb();
  if (!db) return readFallback<Record<string, string>>(STORE_COMPLETIONS, {});
  const tx = db.transaction(STORE_COMPLETIONS, 'readonly');
  const rows = (await reqToPromise(
    tx.objectStore(STORE_COMPLETIONS).getAll(),
  )) as CompletionRecord[];
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.eventId] = r.completedAt;
  }
  return map;
}

export async function setEventCompleted(
  eventId: string,
  completed: boolean,
): Promise<string | null> {
  const completedAt = completed ? formatBeijingIso(Date.now()) : null;
  const db = await openDb();
  if (!db) {
    const map = readFallback<Record<string, string>>(STORE_COMPLETIONS, {});
    if (completed && completedAt) map[eventId] = completedAt;
    else delete map[eventId];
    writeFallback(STORE_COMPLETIONS, map);
    return completedAt;
  }
  const tx = db.transaction(STORE_COMPLETIONS, 'readwrite');
  const store = tx.objectStore(STORE_COMPLETIONS);
  if (completed && completedAt) {
    store.put({ eventId, completedAt } satisfies CompletionRecord);
  } else {
    store.delete(eventId);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return completedAt;
}

export async function loadPreferences(): Promise<UserPreferences> {
  const defaults = createDefaultPreferences();
  const db = await openDb();
  let saved: Partial<UserPreferences> | null = null;

  if (!db) {
    saved = readFallback<Partial<UserPreferences> | null>(STORE_PREFS, null);
  } else {
    const tx = db.transaction(STORE_PREFS, 'readonly');
    const row = (await reqToPromise(tx.objectStore(STORE_PREFS).get('user'))) as
      | ({ key: 'user' } & Partial<UserPreferences>)
      | undefined;
    saved = row ?? null;
  }

  if (!saved) return defaults;

  return {
    ...defaults,
    ...saved,
    exactAlarmEnabled:
      typeof saved.exactAlarmEnabled === 'boolean'
        ? saved.exactAlarmEnabled
        : defaults.exactAlarmEnabled,
    subscribedGames: Array.isArray(saved.subscribedGames)
      ? saved.subscribedGames
      : defaults.subscribedGames,
    reminders: {
      ...defaults.reminders,
      ...(saved.reminders ?? {}),
    },
    webhook: {
      ...defaults.webhook,
      ...(saved.webhook ?? {}),
    },
    webdav: {
      ...defaults.webdav,
      ...(saved.webdav ?? {}),
    },
    devSampleMode: import.meta.env.DEV ? Boolean(saved.devSampleMode) : false,
  };
}

export async function savePreferences(prefs: UserPreferences): Promise<void> {
  const db = await openDb();
  if (!db) {
    writeFallback(STORE_PREFS, prefs);
    return;
  }
  const tx = db.transaction(STORE_PREFS, 'readwrite');
  tx.objectStore(STORE_PREFS).put({ key: 'user', ...prefs });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export interface BackupExportData {
  backupVersion: '1.0.0';
  exportedAt: string;
  manualEvents: GameEvent[];
  completions: Record<string, string>;
  preferences: UserPreferences;
}

export async function exportLocalBackup(): Promise<string> {
  const [manualEvents, completions, preferences] = await Promise.all([
    loadManualEvents(),
    loadCompletions(),
    loadPreferences(),
  ]);
  const bundle: BackupExportData = {
    backupVersion: '1.0.0',
    exportedAt: formatBeijingIso(Date.now()),
    manualEvents,
    completions,
    preferences,
  };
  return JSON.stringify(bundle, null, 2);
}

export async function importLocalBackup(
  jsonText: string,
): Promise<{ ok: true; manualCount: number; completionCount: number } | { ok: false; message: string }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, message: '备份文件不是有效的 JSON。' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: '备份文件结构无效。' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.backupVersion !== '1.0.0') {
    return { ok: false, message: `不支持的备份版本：${String(obj.backupVersion)}` };
  }

  const validManual: GameEvent[] = [];
  if (Array.isArray(obj.manualEvents)) {
    for (const raw of obj.manualEvents) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      const checked = validateManualEventInput({
        id: typeof e.id === 'string' ? e.id : undefined,
        gameId: e.gameId as GameId,
        title: typeof e.title === 'string' ? e.title : '',
        category: e.category as EventCategory,
        startTime: typeof e.startTime === 'string' ? e.startTime : '',
        endTime: typeof e.endTime === 'string' ? e.endTime : '',
        sourceUrl: typeof e.sourceUrl === 'string' ? e.sourceUrl : undefined,
        notes: typeof e.notes === 'string' ? e.notes : undefined,
        redeemCodes: Array.isArray(e.redeemCodes)
          ? e.redeemCodes.filter((x): x is string => typeof x === 'string')
          : undefined,
      });
      if (checked.ok) validManual.push(checked.data);
    }
  }

  const validCompletions: Record<string, string> = {};
  if (obj.completions && typeof obj.completions === 'object' && !Array.isArray(obj.completions)) {
    for (const [k, v] of Object.entries(obj.completions as Record<string, unknown>)) {
      if (k.trim() && typeof v === 'string') {
        validCompletions[k] = v;
      }
    }
  }

  for (const ev of validManual) {
    await upsertManualEvent(ev);
  }
  for (const [eventId] of Object.entries(validCompletions)) {
    await setEventCompleted(eventId, true);
  }

  if (obj.preferences && typeof obj.preferences === 'object') {
    const current = await loadPreferences();
    const p = obj.preferences as Partial<UserPreferences>;
    await savePreferences({
      ...current,
      ...(p.theme === 'light' || p.theme === 'dark' || p.theme === 'oled'
        ? { theme: p.theme }
        : {}),
      ...(typeof p.exactAlarmEnabled === 'boolean'
        ? { exactAlarmEnabled: p.exactAlarmEnabled }
        : {}),
      ...(Array.isArray(p.subscribedGames)
        ? {
            subscribedGames: p.subscribedGames.filter((g): g is GameId =>
              ALL_GAME_IDS.includes(g as GameId),
            ),
          }
        : {}),
      ...(typeof p.remoteDataUrl === 'string' ? { remoteDataUrl: p.remoteDataUrl } : {}),
      ...(p.webhook && typeof p.webhook === 'object'
        ? { webhook: { ...current.webhook, ...p.webhook } }
        : {}),
    });
  }

  return {
    ok: true,
    manualCount: validManual.length,
    completionCount: Object.keys(validCompletions).length,
  };
}
