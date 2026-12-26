import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { EventCategory, GameEvent, GameId } from '@gacha-calendar/shared';
import { ALL_GAME_IDS } from '@/config/games';
import { downloadIcsFile } from '@/platform/icsExport';
import {
  notificationEngine,
  type DevPermissionSimulation,
  type NotificationPermissionState,
  type ReconcileSummary,
} from '@/platform/notifications';
import { isTauriDesktop, listenTraySyncEvent } from '@/platform/tauriRuntime';
import {
  publishWidgetSnapshot,
  type WidgetSnapshotPayload,
} from '@/platform/widgetBridge';
import {
  fetchAndIngestEvents,
  ingestRawPayloadText,
  resolveDataSource,
} from '@/services/dataSync';
import { computeEventTiming, type EventTiming } from '@/services/time';
import { validateManualEventInput, type ManualEventInput } from '@/services/validator';
import type { WebhookConfig } from '@/services/webhook';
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
  permissionState: NotificationPermissionState | null;
  reconcileSummary: ReconcileSummary | null;
  widgetSnapshot: WidgetSnapshotPayload | null;
  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: number) => void;
  refreshData: (silent?: boolean) => Promise<void>;
  reconcileRemindersNow: (notifyUser?: boolean) => Promise<void>;
  refreshWidgetSnapshotNow: (notifyUser?: boolean) => Promise<void>;
  requestNotificationPermission: () => Promise<void>;
  openExactAlarmSettings: () => Promise<void>;
  sendTestNotification: () => Promise<void>;
  setDevPermissionSimulation: (sim: DevPermissionSimulation | null) => Promise<void>;
  exportSingleIcs: (event: GameEvent) => void;
  exportBatchIcs: (scope: 'all' | 'urgent') => void;
  toggleComplete: (eventId: string) => Promise<void>;
  saveManual: (
    input: ManualEventInput,
  ) => Promise<{ ok: true; event: GameEvent } | { ok: false; message: string }>;
  removeManual: (eventId: string) => Promise<void>;
  toggleGameSubscribed: (gameId: GameId) => Promise<void>;
  setSubscribedGames: (gameIds: GameId[]) => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  setExactAlarmEnabled: (enabled: boolean) => Promise<void>;
  setRemoteDataUrl: (url: string) => Promise<void>;
  updateReminderPref: (
    category: EventCategory,
    patch: { enabled?: boolean; leadMinutes?: number },
  ) => Promise<void>;
  updateWebhookConfig: (patch: Partial<WebhookConfig>) => Promise<void>;
  updateWebDavConfig: (patch: Partial<WebDavConfig>) => Promise<void>;
  toggleDevSampleMode: (enabled: boolean) => Promise<void>;
  runDevFaultTest: (
    kind: 'htmlErrorPage' | 'incompatibleMajor' | 'olderSnapshot',
  ) => Promise<void>;
  exportBackup: () => Promise<string>;
  importBackup: (
    jsonText: string,
  ) => Promise<{ ok: true; message: string } | { ok: false; message: string }>;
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
  const [permissionState, setPermissionState] =
    useState<NotificationPermissionState | null>(null);
  const [reconcileSummary, setReconcileSummary] = useState<ReconcileSummary | null>(null);
  const [widgetSnapshot, setWidgetSnapshot] = useState<WidgetSnapshotPayload | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toastSeqRef = useRef(1);
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const completionsRef = useRef(completions);
  completionsRef.current = completions;
  const tzOffsetRef = useRef(new Date().getTimezoneOffset());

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
        setSyncStatus({ state: 'warning', message: outcome.message });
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

  const activeSnapshot =
    import.meta.env.DEV && preferences.devSampleMode ? devSampleEvents : snapshot;

  const mergedRawEvents = useMemo<GameEvent[]>(() => {
    const remoteList = activeSnapshot?.payload.events ?? [];
    const mergedMap = new Map<string, GameEvent>();
    for (const ev of remoteList) mergedMap.set(ev.id, ev);
    for (const ev of manualEvents) mergedMap.set(ev.id, { ...ev, isManual: true });
    return Array.from(mergedMap.values());
  }, [activeSnapshot, manualEvents]);

  const allEnrichedEvents = useMemo<EnrichedEvent[]>(() => {
    return mergedRawEvents.map((ev) => {
      const completedAt = completions[ev.id] ?? null;
      const isCompleted = completedAt !== null;
      const timing = computeEventTiming(ev, nowMs, isCompleted);
      return {
        event: { ...ev, isCompleted },
        isCompleted,
        completedAt,
        timing,
      };
    });
  }, [mergedRawEvents, completions, nowMs]);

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

  const livestreamCodeEvents = useMemo(() => {
    return subscribedEvents
      .filter((item) => item.timing.hasRedeemArchive)
      .sort((a, b) => b.timing.startMs - a.timing.startMs);
  }, [subscribedEvents]);

  // Phase 3: Reconcile Android local notifications + publish Widget shared snapshot
  const reconcileRemindersNow = useCallback(
    async (notifyUser = false) => {
      const [perm, summary] = await Promise.all([
        notificationEngine.checkPermissions(),
        notificationEngine.reconcileSchedules(
          mergedRawEvents,
          completions,
          prefsRef.current,
          Date.now(),
        ),
      ]);
      setPermissionState(perm);
      setReconcileSummary(summary);
      if (notifyUser) {
        showToast(
          `对账完成：已排程 ${summary.scheduledCount} 条（新增 ${summary.added} / 撤销 ${summary.canceled} / 不变 ${summary.unchanged}）`,
          summary.degradedToInexact || summary.channelWarning ? 'warning' : 'success',
        );
      }
    },
    [mergedRawEvents, completions, showToast],
  );

  const refreshWidgetSnapshotNow = useCallback(
    async (notifyUser = false) => {
      const snap = await publishWidgetSnapshot(
        mergedRawEvents,
        prefsRef.current.subscribedGames,
        completions,
        Date.now(),
      );
      setWidgetSnapshot(snap);
      if (notifyUser) {
        showToast(`微件共享快照已刷新（含 ${snap.topEvents.length} 条优先活动）`, 'success');
      }
    },
    [mergedRawEvents, completions, showToast],
  );

  // Auto-reconcile & sync widget snapshot whenever core inputs change after hydration
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      const [perm, summary, widget] = await Promise.all([
        notificationEngine.checkPermissions(),
        notificationEngine.reconcileSchedules(
          mergedRawEvents,
          completions,
          preferences,
          Date.now(),
        ),
        publishWidgetSnapshot(
          mergedRawEvents,
          preferences.subscribedGames,
          completions,
          Date.now(),
        ),
      ]);
      if (cancelled) return;
      setPermissionState(perm);
      setReconcileSummary(summary);
      setWidgetSnapshot(widget);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, mergedRawEvents, completions, preferences]);

  // Foreground / reconnect / timezone drift reconciliation (REVIEW.md §2.3 & §3)
  useEffect(() => {
    const handleResume = () => {
      const now = Date.now();
      setNowMs(now);
      const currentTz = new Date().getTimezoneOffset();
      if (currentTz !== tzOffsetRef.current) {
        tzOffsetRef.current = currentTz;
      }
      void refreshData(true).then(() => reconcileRemindersNow(false));
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') handleResume();
    };
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', onVisibility);

    let capListenerPromise: Promise<{ remove: () => Promise<void> }> | null = null;
    if (Capacitor.isNativePlatform()) {
      capListenerPromise = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) handleResume();
      });
    }

    return () => {
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', onVisibility);
      if (capListenerPromise) {
        void capListenerPromise.then((h) => h.remove());
      }
    };
  }, [refreshData, reconcileRemindersNow]);

  // Tauri Windows desktop: tray menu "立即同步数据" bridge
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let disposed = false;
    let unlistenFn: (() => void) | null = null;

    void listenTraySyncEvent(() => {
      void refreshData(false).then(() => reconcileRemindersNow(false));
    }).then((unlisten) => {
      if (disposed) {
        unlisten?.();
      } else {
        unlistenFn = unlisten;
      }
    });

    return () => {
      disposed = true;
      unlistenFn?.();
    };
  }, [refreshData, reconcileRemindersNow]);

  // Tauri Windows desktop: periodic due-reminder polling & silent tray background sync
  useEffect(() => {
    if (!ready || !isTauriDesktop()) return;

    const runPoll = () => {
      void notificationEngine
        .pollDesktopReminders(completionsRef.current, Date.now())
        .then((res) => {
          if (res && res.fired > 0) {
            setReconcileSummary(res.summary);
          }
        });
    };

    const pollTimer = window.setInterval(runPoll, 15_000);
    const bgSyncTimer = window.setInterval(() => {
      void refreshData(true);
    }, 30 * 60_000);

    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(bgSyncTimer);
    };
  }, [ready, refreshData]);

  const persistPrefs = useCallback(async (next: UserPreferences) => {
    setPreferences(next);
    prefsRef.current = next;
    await savePreferences(next);
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    const result = await notificationEngine.requestNotificationPermission();
    await reconcileRemindersNow(false);
    if (result === 'granted') {
      showToast('通知权限已授予，已重新对账排程', 'success');
    } else if (result === 'denied') {
      showToast('通知权限被拒绝，将继续在站内保留待办并建议导出 .ics 兜底', 'warning');
    } else {
      showToast('当前环境不支持系统通知权限申请', 'info');
    }
  }, [reconcileRemindersNow, showToast]);

  const openExactAlarmSettings = useCallback(async () => {
    const res = await notificationEngine.openExactAlarmSettings();
    await reconcileRemindersNow(false);
    showToast(res.message, res.ok ? 'success' : 'info');
  }, [reconcileRemindersNow, showToast]);

  const sendTestNotification = useCallback(async () => {
    const res = await notificationEngine.sendTestNotification();
    showToast(res.message, res.ok ? 'success' : 'warning');
  }, [showToast]);

  const setDevPermissionSimulation = useCallback(
    async (sim: DevPermissionSimulation | null) => {
      if (!import.meta.env.DEV) return;
      notificationEngine.setDevSimulation(sim);
      await reconcileRemindersNow(true);
    },
    [reconcileRemindersNow],
  );

  const exportSingleIcs = useCallback(
    (event: GameEvent) => {
      const safeName = event.id.replace(/[^A-Za-z0-9_-]/g, '-');
      const res = downloadIcsFile(
        [event],
        prefsRef.current.reminders,
        `xunxingli-${safeName}.ics`,
      );
      if (res.ok) {
        showToast('已导出单条活动 .ics 日历文件（含 UTC+8 与提前提醒）', 'success');
      }
    },
    [showToast],
  );

  const exportBatchIcs = useCallback(
    (scope: 'all' | 'urgent') => {
      const targets =
        scope === 'urgent'
          ? urgentEvents.map((i) => i.event)
          : subscribedEvents
              .filter((i) => !i.isCompleted && i.timing.phase !== 'expired')
              .map((i) => i.event);

      if (targets.length === 0) {
        showToast('当前没有可导出的未完成活动', 'warning');
        return;
      }
      const res = downloadIcsFile(
        targets,
        prefsRef.current.reminders,
        scope === 'urgent'
          ? 'xunxingli-urgent-events.ics'
          : 'xunxingli-all-events.ics',
      );
      if (res.ok) {
        showToast(`已导出 ${res.count} 条活动到 .ics 日历文件（可直接导入系统日历）`, 'success');
      }
    },
    [urgentEvents, subscribedEvents, showToast],
  );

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
        await notificationEngine.cancelForEvent(eventId);
        showToast('已标记完成（关联本地闹钟已撤销）', 'success');
      } else {
        showToast('已恢复为未完成（已自动重新排程提醒）', 'info');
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
      await notificationEngine.cancelForEvent(eventId);
      setCompletions((prev) => {
        const copy = { ...prev };
        delete copy[eventId];
        return copy;
      });
      showToast('已删除手动活动并撤销关联提醒', 'info');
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

  const setExactAlarmEnabled = useCallback(
    async (exactAlarmEnabled: boolean) => {
      await persistPrefs({ ...prefsRef.current, exactAlarmEnabled });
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

  const updateWebhookConfig = useCallback(
    async (patch: Partial<WebhookConfig>) => {
      const cur = prefsRef.current;
      await persistPrefs({
        ...cur,
        webhook: { ...cur.webhook, ...patch },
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
        const msg = outcome.message;
        setSyncStatus({ state: 'warning', message: `拦截成功：${msg}` });
        showToast(`缓存保护生效：${msg}`, 'success');
      } else {
        showToast('警告：异常载荷未被拦截', 'error');
      }
    },
    [showToast, snapshot],
  );

  const exportBackup = useCallback(async () => exportLocalBackup(), []);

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
      permissionState,
      reconcileSummary,
      widgetSnapshot,
      toasts,
      showToast,
      dismissToast,
      refreshData,
      reconcileRemindersNow,
      refreshWidgetSnapshotNow,
      requestNotificationPermission,
      openExactAlarmSettings,
      sendTestNotification,
      setDevPermissionSimulation,
      exportSingleIcs,
      exportBatchIcs,
      toggleComplete,
      saveManual,
      removeManual,
      toggleGameSubscribed,
      setSubscribedGames,
      setTheme,
      setExactAlarmEnabled,
      setRemoteDataUrl,
      updateReminderPref,
      updateWebhookConfig,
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
      permissionState,
      reconcileSummary,
      widgetSnapshot,
      toasts,
      showToast,
      dismissToast,
      refreshData,
      reconcileRemindersNow,
      refreshWidgetSnapshotNow,
      requestNotificationPermission,
      openExactAlarmSettings,
      sendTestNotification,
      setDevPermissionSimulation,
      exportSingleIcs,
      exportBatchIcs,
      toggleComplete,
      saveManual,
      removeManual,
      toggleGameSubscribed,
      setSubscribedGames,
      setTheme,
      setExactAlarmEnabled,
      setRemoteDataUrl,
      updateReminderPref,
      updateWebhookConfig,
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
