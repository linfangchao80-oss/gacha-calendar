import React, { useEffect, useState } from 'react';
import type { EventCategory, GameId } from '@gacha-calendar/shared';
import {
  BellRing,
  CheckSquare,
  Clock,
  FlaskConical,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Smartphone,
  Square,
  Sun,
} from 'lucide-react';
import { CATEGORIES_REGISTRY } from '@/config/categories';
import { ALL_GAME_IDS, GAME_GROUPS } from '@/config/games';
import { formatBeijingClock } from '@/services/time';
import { useAppStore } from '@/stores/useAppStore';
import { CategoryIcon } from '@/components/shared/CategoryBadge';
import { GameAvatar } from '@/components/shared/GameBadge';

export type StatusFilter = 'all' | 'active' | 'ending_soon' | 'upcoming' | 'completed';

interface Props {
  statusFilter: StatusFilter;
  onStatusFilterChange: (f: StatusFilter) => void;
  selectedCategories: Set<EventCategory>;
  onToggleCategory: (cat: EventCategory) => void;
  onResetCategories: () => void;
  onOpenManualCreate: () => void;
  onOpenReminders: () => void;
  onOpenSettings: () => void;
}

export const DesktopSidebar: React.FC<Props> = ({
  statusFilter,
  onStatusFilterChange,
  selectedCategories,
  onToggleCategory,
  onResetCategories,
  onOpenManualCreate,
  onOpenReminders,
  onOpenSettings,
}) => {
  const {
    preferences,
    subscribedEvents,
    allEnrichedEvents,
    syncStatus,
    reconcileSummary,
    refreshData,
    toggleGameSubscribed,
    setSubscribedGames,
    setTheme,
    toggleDevSampleMode,
  } = useAppStore();

  const [clockText, setClockText] = useState(() => formatBeijingClock(Date.now()));
  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatBeijingClock(Date.now())), 1000);
    return () => window.clearInterval(id);
  }, []);

  const counts = {
    all: subscribedEvents.filter((e) => e.timing.phase !== 'expired' || e.timing.hasRedeemArchive).length,
    active: subscribedEvents.filter((e) => !e.isCompleted && e.timing.phase === 'active').length,
    ending_soon: subscribedEvents.filter(
      (e) => !e.isCompleted && (e.timing.urgency === 'critical' || e.timing.urgency === 'soon'),
    ).length,
    upcoming: subscribedEvents.filter((e) => !e.isCompleted && e.timing.phase === 'upcoming').length,
    completed: subscribedEvents.filter((e) => e.isCompleted).length,
  };

  const activeCountByGame = new Map<GameId, number>();
  for (const item of allEnrichedEvents) {
    if (!item.isCompleted && item.timing.phase !== 'expired') {
      activeCountByGame.set(
        item.event.gameId,
        (activeCountByGame.get(item.event.gameId) ?? 0) + 1,
      );
    }
  }

  const statusItems: Array<{ id: StatusFilter; label: string; count: number; highlight?: boolean }> = [
    { id: 'all', label: '全部追踪', count: counts.all },
    { id: 'ending_soon', label: '即将截止（≤3天）', count: counts.ending_soon, highlight: true },
    { id: 'active', label: '进行中', count: counts.active },
    { id: 'upcoming', label: '即将开始', count: counts.upcoming },
    { id: 'completed', label: '已完成打卡', count: counts.completed },
  ];

  const allSelected = preferences.subscribedGames.length === ALL_GAME_IDS.length;
  const hasReminderWarn = Boolean(reconcileSummary?.channelWarning);

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-line bg-surface">
      <div className="border-b border-line px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img src="./icon.svg" alt="" className="h-7 w-7 rounded-lg" />
            <div>
              <h1 className="text-sm font-bold tracking-tight text-ink">巡星历</h1>
              <div className="text-[11px] text-ink-muted">二游活动防漏日历</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshData(false)}
            disabled={syncStatus.state === 'loading'}
            className="rounded-lg border border-line bg-subtle p-1.5 text-ink-secondary transition-colors hover:border-brand hover:text-ink disabled:opacity-50"
            title="同步最新 events.json"
            aria-label="同步最新数据"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                syncStatus.state === 'loading' ? 'animate-spin' : ''
              }`}
            />
          </button>
        </div>

        <div className="mt-2.5 flex items-center justify-between rounded-lg bg-subtle/80 px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3 w-3 text-brand" />
            <span>UTC+8</span>
          </span>
          <span className="font-medium text-ink">{clockText}</span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onOpenManualCreate}
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-brand px-2.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>手动录入</span>
          </button>
          <button
            type="button"
            onClick={onOpenReminders}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
              hasReminderWarn
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                : 'border-line bg-subtle text-ink hover:border-brand'
            }`}
          >
            <BellRing className="h-3.5 w-3.5 text-brand" />
            <span>防漏提醒</span>
            {reconcileSummary && reconcileSummary.scheduledCount > 0 && (
              <span className="rounded bg-brand-soft px-1 font-mono text-[10px] text-brand">
                {reconcileSummary.scheduledCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5">
        <div>
          <div className="mb-1.5 px-1.5 text-[11px] font-semibold tracking-wide text-ink-muted">
            进度视图
          </div>
          <div className="space-y-0.5">
            {statusItems.map((st) => {
              const active = statusFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onStatusFilterChange(st.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  <span>{st.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] ${
                      st.highlight && st.count > 0
                        ? 'bg-rose-500/15 font-semibold text-rose-500'
                        : active
                          ? 'bg-brand/15 text-brand'
                          : 'bg-subtle text-ink-muted'
                    }`}
                  >
                    {st.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-semibold tracking-wide text-ink-muted">
              事件类型
            </span>
            {selectedCategories.size > 0 && (
              <button
                type="button"
                onClick={onResetCategories}
                className="text-[11px] text-brand hover:underline"
              >
                重置
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {CATEGORIES_REGISTRY.map((cat) => {
              const active = selectedCategories.has(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCategory(cat.id)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-brand bg-brand-soft text-ink'
                      : 'border-line bg-subtle/40 text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  <span style={{ color: cat.color }}>
                    <CategoryIcon category={cat.id} className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate">{cat.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-semibold tracking-wide text-ink-muted">
              我的游戏库（{preferences.subscribedGames.length}/{ALL_GAME_IDS.length}）
            </span>
            <button
              type="button"
              onClick={() =>
                void setSubscribedGames(allSelected ? [] : [...ALL_GAME_IDS])
              }
              className="text-[11px] text-brand hover:underline"
            >
              {allSelected ? '清空' : '全选'}
            </button>
          </div>

          <div className="space-y-3">
            {GAME_GROUPS.map((grp) => (
              <div key={grp.id}>
                <div className="mb-1 px-1.5 text-[10px] font-medium text-ink-muted">
                  {grp.label}
                </div>
                <div className="space-y-0.5">
                  {grp.games.map((g) => {
                    const checked = preferences.subscribedGames.includes(g.id);
                    const count = activeCountByGame.get(g.id) ?? 0;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => void toggleGameSubscribed(g.id)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                          checked
                            ? 'text-ink hover:bg-subtle'
                            : 'text-ink-muted opacity-65 hover:bg-subtle hover:opacity-100'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-brand" />
                        ) : (
                          <Square className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                        )}
                        <GameAvatar gameId={g.id} size="xs" />
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {g.shortName}
                        </span>
                        {count > 0 && (
                          <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="border-t border-line px-3 py-2.5">
        {import.meta.env.DEV && (
          <button
            type="button"
            onClick={() => void toggleDevSampleMode(!preferences.devSampleMode)}
            className={`mb-2 flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              preferences.devSampleMode
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-500'
                : 'border-line bg-subtle/60 text-ink-secondary hover:text-ink'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <FlaskConical className="h-3.5 w-3.5" />
              <span>开发调试样例</span>
            </span>
            <span>{preferences.devSampleMode ? '已开启' : '未开启'}</span>
          </button>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-line bg-subtle p-0.5">
            {(
              [
                { id: 'light', icon: <Sun className="h-3.5 w-3.5" />, label: '浅色主题' },
                { id: 'dark', icon: <Moon className="h-3.5 w-3.5" />, label: '深色主题' },
                { id: 'oled', icon: <Smartphone className="h-3.5 w-3.5" />, label: 'OLED纯黑' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void setTheme(t.id)}
                title={t.label}
                aria-label={t.label}
                className={`rounded-md p-1.5 transition-colors ${
                  preferences.theme === t.id
                    ? 'bg-surface text-brand shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {t.icon}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:border-brand hover:text-ink"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>设置与备份</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
