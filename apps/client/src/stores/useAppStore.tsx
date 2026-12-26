import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { EventCategory, GameEvent, GameId } from '@gacha-calendar/shared';
import { ALL_GAME_IDS } from '@/config/games';
import { webNotificationAdapter } from '@/platform/notifications';
import {
  fetchAndIngestEvents,
  ingestRawPayloadText,
  resolveDataSource,
} from '@/services/dataSync';
import { computeEventTiming, type EventTiming } from '@/services/time';
import { validateManualEventInput, type ManualEventInput } from '@/services/validator';
import {
  clearRemoteSnapshot,
  createDefaultPreferences,
  deleteManualEvent,
  exportLocalBackup,
  importLocalBackup,
  loadCompletions,
  loadManualEvents,
  loadPreferences,
  loadSnapshot,
  savePreferences,
  setEventCompleted,
  upsertManualEvent,
  type StoredSnapshot,
  type ThemeMode,
  type UserPreferences,
} from '@/storage/db';
import type { WebDavConfig } from '@/storage/syncProvider';

export interface EnrichedEvent {
  event: GameEvent;
  isCompleted: boolean;
  completedAt: string | null;
  timing: EventTiming;
}

export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface SyncStatus {
  state: 'idle' | 'loading' | 'ok' | 'warning' | 'error';
  message: string;
  details?: string[];
  lastAttemptAt?: string;
}

interface AppContextValue {
  ready: boolean;
  nowMs: number;
  snapshot: StoredSnapshot | null;
  manualEvents: GameEvent[];
  completions: Record<string, string>;
  preferences: UserPreferences;
  allEnrichedEvents: EnrichedEvent[];
  subscribedEvents: EnrichedEvent[];
  urgentEvents: EnrichedEvent[];
  livestreamCodeEvents: EnrichedEvent[];
  syncStatus: SyncStatus;
  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: number) => void;
  refreshData: (silent?: boolean) => Promise<void>;
  toggleComplete: (eventId: string) => Promise<void>;
  saveManual: (input: ManualEventInput) => Promise<{ ok: true; event: GameEvent } | { ok: false; message: string }>;
  removeManual: (eventId: string) => Promise<void>;
  toggleGameSubscribed: (gameId: GameId) => Promise<void>;
  setSubscribedGames: (gameIds: GameId[]) => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  setRemoteDataUrl: (url: string) => Promise<void>;
  updateReminderPref: (
    category: EventCategory,
    patch: { enabled?: boolean; leadMinutes?: number },
  ) => Promise<void>;
  updateWebDavConfig: (patch: Partial<WebDavConfig>) => Promise<void>;
  toggleDevSampleMode: (enabled: boolean) => Promise<void>;
  runDevFaultTest: (kind: 'htmlErrorPage' | 'incompatibleMajor' | 'olderSnapshot') => Promise<void>;
  exportBackup: () => Promise<string>;
  importBackup: (jsonText: string) => Promise<{ ok: true; message: string } | { ok: false; message: string }>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [snapshot, setSnapshot] = useState<StoredSnapshot | null>(null);
  const [manualEvents, setManualEvents] = useState<GameEvent[]>([]);
  const [completions, setCompletions] = useState<Record<string, string>>({});
  const [preferences, setPreferences] = useState<UserPreferences>(createDefaultPreferences);
  const [devSampleEvents, setDevSampleEvents] = useState<StoredSnapshot | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: 'idle',
    message: '准备加载缓存...',
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toastSeqRef = useRef(1);
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastItem['tone'] = 'info') => {
      const id = toastSeqRef.current++;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3200);
    },
    [],
  );

  // Sync theme attribute & theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', preferences.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        preferences.theme === 'light'
          ? '#F4F5F7'
          : preferences.theme === 'oled'
            ? '#000000'
            : '#0F1217',
      );
    }
  }, [preferences.theme]);

  // Tick every 30s to keep countdowns & [startTime, endTime) boundaries accurate
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const loadDevSamplesIfNeeded = useCallback(async (enabled: boolean) => {
    if (!import.meta.env.DEV || !enabled) {
      setDevSampleEvents(null);
      return;
    }
    const mod = await import('@/services/devSampleData');
    const payload = mod.buildDevSamplePayload(Date.now());
    setDevSampleEvents({
      key: 'remote',
      payload,
      fetchedAt: payload.generatedAt,
      sourceLabel: '开发模式调试样例（仅 DEV 可用）',
    });
  }, []);

  const refreshData = useCallback(
    async (silent = false) => {
      const currentPrefs = prefsRef.current;
      if (import.meta.env.DEV && currentPrefs.devSampleMode) {
        await loadDevSamplesIfNeeded(true);
        setSyncStatus({
          state: 'ok',
          message: '当前处于开发调试样例模式（不影响本地真实缓存）。',
        });
        if (!silent) showToast('已刷新开发调试样例数据', 'info');
        return;
      }

      const source = resolveDataSource(currentPrefs.remoteDataUrl);
      if (!source.url) {
        setSyncStatus({
          state: 'warning',
          message: '未配置远端 events.json 地址，当前仅展示离线缓存与手动活动。',
        });
        return;
      }

      setSyncStatus({ state: 'loading', message: '正在拉取最新活动数据...' });
      const outcome = await fetchAndIngestEvents(source.url, source.label);

      if (outcome.ok && outcome.applied) {
        setSnapshot(outcome.snapshot);
        setSyncStatus({
          state: 'ok',
          message: `已同步 ${outcome.snapshot.payload.events.length} 条活动（schema v${outcome.snapshot.payload.schemaVersion}）`,
        });
        if (!silent) {
          showToast(`同步成功：共 ${outcome.snapshot.payload.events.length} 条活动`, 'success');
        }
      } else if (outcome.ok && !outcome.applied) {
        setSyncStatus({
          state: 'warning',
          message: outcome.message,
        });
        if (!silent) showToast(outcome.message, 'warning');
      } else {
        setSyncStatus({
          state: outcome.code === 'EVENTS_FILE_NOT_FOUND' ? 'warning' : 'error',
          message: outcome.message,
          details: outcome.details,
        });
        if (!silent) showToast(outcome.message, 'warning');
      }
    },
    [loadDevSamplesIfNeeded, showToast],
  );

  // Initial offline-first hydration + background fetch
  useEffect(() => {
    let active = true;
    (async () => {
      const [storedSnap, storedManual, storedCompletions, storedPrefs] =
        await Promise.all([
          loadSnapshot(),
          loadManualEvents(),
          loadCompletions(),
          loadPreferences(),
        ]);

      if (!active) return;
      setSnapshot(storedSnap);
      setManualEvents(storedManual);
      setCompletions(storedCompletions);
      setPreferences(storedPrefs);
      prefsRef.current = storedPrefs;
      setReady(true);

      if (import.meta.env.DEV && storedPrefs.devSampleMode) {
        await loadDevSamplesIfNeeded(true);
        if (active) {
          setSyncStatus({
            state: 'ok',
            message: '当前处于开发调试样例模式（不覆盖真实缓存）。',
          });
        }
      } else {
        await refreshData(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [loadDevSamplesIfNeeded, refreshData]);

  // Refresh on reconnect / foreground return per REVIEW.md §3
  useEffect(() => {
    const onOnline = () => {
      setNowMs(Date.now());
      void refreshData(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        void refreshData(true);
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshData]);

  const activeSnapshot =
    import.meta.env.DEV && preferences.devSampleMode ? devSampleEvents : snapshot;

  const allEnrichedEvents = useMemo<EnrichedEvent[]>(() => {
    const remoteList = activeSnapshot?.payload.events ?? [];
    const mergedMap = new Map<string, GameEvent>();

    for (const ev of remoteList) {
      mergedMap.set(ev.id, ev);
    }
    for (const ev of manualEvents) {
      mergedMap.set(ev.id, { ...ev, isManual: true });
    }

    const list: EnrichedEvent[] = [];
    for (const ev of mergedMap.values()) {
      const completedAt = completions[ev.id] ?? null;
      const isCompleted = completedAt !== null;
      const timing = computeEventTiming(ev, nowMs, isCompleted);
      list.push({
        event: { ...ev, isCompleted },
        isCompleted,
        completedAt,
        timing,
      });
    }
    return list;
  }, [activeSnapshot, manualEvents, completions, nowMs]);

  const subscribedSet = useMemo(
    () => new Set<GameId>(preferences.subscribedGames),
    [preferences.subscribedGames],
  );

  const subscribedEvents = useMemo(
    () => allEnrichedEvents.filter((item) => subscribedSet.has(item.event.gameId)),
    [allEnrichedEvents, subscribedSet],
  );

  const urgentEvents = useMemo(() => {
    return subscribedEvents
      .filter(
        (item) =>
          !item.isCompleted &&
          (item.timing.urgency === 'critical' || item.timing.urgency === 'soon'),
      )
      .sort((a, b) => a.timing.remainingMs - b.timing.remainingMs);
  }, [subscribedEvents]);

  // Livestream events with redeemCodes remain visible even after broadcast endTime (REVIEW.md §1)
  const livestreamCodeEvents = useMemo(() => {
    return subscribedEvents
      .filter((item) => item.timing.hasRedeemArchive)
      .sort((a, b) => b.timing.startMs - a.timing.startMs);
  }, [subscribedEvents]);

  const persistPrefs = useCallback(async (next: UserPreferences) => {
    setPreferences(next);
    prefsRef.current = next;
    await savePreferences(next);
  }, []);

  const toggleComplete = useCallback(
    async (eventId: string) => {
      const wasCompleted = Boolean(completions[eventId]);
      const nextCompleted = !wasCompleted;
      const completedAt = await setEventCompleted(eventId, nextCompleted);
      setCompletions((prev) => {
        const copy = { ...prev };
        if (nextCompleted && completedAt) copy[eventId] = completedAt;
        else delete copy[eventId];
        return copy;
      });
      if (nextCompleted) {
        await webNotificationAdapter.cancelForEvent(eventId);
        showToast('已标记完成（关联提醒已取消）', 'success');
      } else {
        showToast('已恢复为未完成', 'info');
      }
    },
    [completions, showToast],
  );

  const saveManual = useCallback(
    async (input: ManualEventInput) => {
      const checked = validateManualEventInput(input);
      if (!checked.ok) {
        return { ok: false as const, message: checked.message };
      }
      await upsertManualEvent(checked.data);
      setManualEvents((prev) => {
        const idx = prev.findIndex((e) => e.id === checked.data.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = checked.data;
          return copy;
        }
        return [checked.data, ...prev];
      });
      showToast(input.id ? '已更新手动活动' : '已添加手动活动', 'success');
      return { ok: true as const, event: checked.data };
    },
    [showToast],
  );

  const removeManual = useCallback(
    async (eventId: string) => {
      await deleteManualEvent(eventId);
      setManualEvents((prev) => prev.filter((e) => e.id !== eventId));
      await setEventCompleted(eventId, false);
      setCompletions((prev) => {
        const copy = { ...prev };
        delete copy[eventId];
        return copy;
      });
      showToast('已删除手动活动', 'info');
    },
    [showToast],
  );

  const toggleGameSubscribed = useCallback(
    async (gameId: GameId) => {
      const cur = prefsRef.current;
      const exists = cur.subscribedGames.includes(gameId);
      const nextGames = exists
        ? cur.subscribedGames.filter((g) => g !== gameId)
        : ALL_GAME_IDS.filter(
            (g) => g === gameId || cur.subscribedGames.includes(g),
          );
      await persistPrefs({ ...cur, subscribedGames: nextGames });
    },
    [persistPrefs],
  );

  const setSubscribedGames = useCallback(
    async (gameIds: GameId[]) => {
      await persistPrefs({ ...prefsRef.current, subscribedGames: gameIds });
    },
    [persistPrefs],
  );

  const setTheme = useCallback(
    async (theme: ThemeMode) => {
      await persistPrefs({ ...prefsRef.current, theme });
    },
    [persistPrefs],
  );

  const setRemoteDataUrl = useCallback(
    async (remoteDataUrl: string) => {
      await persistPrefs({ ...prefsRef.current, remoteDataUrl: remoteDataUrl.trim() });
      showToast('数据源地址已保存', 'success');
    },
    [persistPrefs, showToast],
  );

  const updateReminderPref = useCallback(
    async (
      category: EventCategory,
      patch: { enabled?: boolean; leadMinutes?: number },
    ) => {
      const cur = prefsRef.current;
      await persistPrefs({
        ...cur,
        reminders: {
          ...cur.reminders,
          [category]: {
            ...cur.reminders[category],
            ...patch,
          },
        },
      });
    },
    [persistPrefs],
  );

  const updateWebDavConfig = useCallback(
    async (patch: Partial<WebDavConfig>) => {
      const cur = prefsRef.current;
      await persistPrefs({
        ...cur,
        webdav: { ...cur.webdav, ...patch },
      });
    },
    [persistPrefs],
  );

  const toggleDevSampleMode = useCallback(
    async (enabled: boolean) => {
      if (!import.meta.env.DEV) return;
      const next = { ...prefsRef.current, devSampleMode: enabled };
      await persistPrefs(next);
      if (enabled) {
        await loadDevSamplesIfNeeded(true);
        setSyncStatus({
          state: 'ok',
          message: '已开启开发调试样例模式（含 8 款游戏与 REVIEW.md 边界样例）。',
        });
        showToast('已开启开发调试样例模式', 'info');
      } else {
        setDevSampleEvents(null);
        await refreshData(true);
        showToast('已切回真实数据模式', 'info');
      }
    },
    [loadDevSamplesIfNeeded, persistPrefs, refreshData, showToast],
  );

  const runDevFaultTest = useCallback(
    async (kind: 'htmlErrorPage' | 'incompatibleMajor' | 'olderSnapshot') => {
      if (!import.meta.env.DEV) return;
      const mod = await import('@/services/devSampleData');
      // Ensure a baseline valid snapshot exists first if testing olderSnapshot
      if (kind === 'olderSnapshot' && !snapshot) {
        const seed = mod.buildDevSamplePayload(Date.now());
        const res = await ingestRawPayloadText(
          JSON.stringify(seed),
          '故障演练基线快照',
          { allowOlder: true },
        );
        if (res.ok && res.applied) {
          setSnapshot(res.snapshot);
        }
      }
      const outcome = await ingestRawPayloadText(
        mod.DEV_FAULT_INJECTION_SAMPLES[kind],
        `故障演练:${kind}`,
      );
      if (!outcome.ok || !outcome.applied) {
        const msg = !outcome.ok ? outcome.message : outcome.message;
        setSyncStatus({ state: 'warning', message: `拦截成功：${msg}` });
        showToast(`缓存保护生效：${msg}`, 'success');
      } else {
        showToast('警告：异常载荷未被拦截', 'error');
      }
    },
    [showToast, snapshot],
  );

  const exportBackup = useCallback(async () => {
    return exportLocalBackup();
  }, []);

  const importBackup = useCallback(
    async (jsonText: string) => {
      const res = await importLocalBackup(jsonText);
      if (!res.ok) {
        showToast(res.message, 'error');
        return { ok: false as const, message: res.message };
      }
      const [m, c, p] = await Promise.all([
        loadManualEvents(),
        loadCompletions(),
        loadPreferences(),
      ]);
      setManualEvents(m);
      setCompletions(c);
      setPreferences(p);
      prefsRef.current = p;
      const msg = `导入完成：合并 ${res.manualCount} 条手动活动与 ${res.completionCount} 条打卡记录`;
      showToast(msg, 'success');
      return { ok: true as const, message: msg };
    },
    [showToast],
  );

  // Clean up any accidental stale dev snapshot on production builds
  useEffect(() => {
    if (!import.meta.env.DEV && snapshot?.sourceLabel.includes('开发模式调试样例')) {
      void clearRemoteSnapshot().then(() => setSnapshot(null));
    }
  }, [snapshot]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      nowMs,
      snapshot: activeSnapshot,
      manualEvents,
      completions,
      preferences,
      allEnrichedEvents,
      subscribedEvents,
      urgentEvents,
      livestreamCodeEvents,
      syncStatus,
      toasts,
      showToast,
      dismissToast,
      refreshData,
      toggleComplete,
      saveManual,
      removeManual,
      toggleGameSubscribed,
      setSubscribedGames,
      setTheme,
      setRemoteDataUrl,
      updateReminderPref,
      updateWebDavConfig,
      toggleDevSampleMode,
      runDevFaultTest,
      exportBackup,
      importBackup,
    }),
    [
      ready,
      nowMs,
      activeSnapshot,
      manualEvents,
      completions,
      preferences,
      allEnrichedEvents,
      subscribedEvents,
      urgentEvents,
      livestreamCodeEvents,
      syncStatus,
      toasts,
      showToast,
      dismissToast,
      refreshData,
      toggleComplete,
      saveManual,
      removeManual,
      toggleGameSubscribed,
      setSubscribedGames,
      setTheme,
      setRemoteDataUrl,
      updateReminderPref,
      updateWebDavConfig,
      toggleDevSampleMode,
      runDevFaultTest,
      exportBackup,
      importBackup,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
