import React, { useMemo, useState } from 'react';
import type { EventCategory, GameId } from '@gacha-calendar/shared';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CalendarPlus,
  Check,
  Database,
  FlaskConical,
  Gamepad2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { CATEGORIES_REGISTRY } from '@/config/categories';
import { ALL_GAME_IDS, GAME_GROUPS, GAME_META_MAP } from '@/config/games';
import { useAppStore, type EnrichedEvent } from '@/stores/useAppStore';
import { GameAvatar } from '@/components/shared/GameBadge';
import { RedeemCodeList } from '@/components/shared/RedeemCodeList';
import { ReminderCenterPanel } from '@/components/shared/ReminderCenterPanel';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { SwipeableEventCard } from './SwipeableEventCard';

type MobileTab = 'timeline' | 'urgent' | 'library' | 'settings';

interface Props {
  onSelectEvent: (item: EnrichedEvent) => void;
  onOpenManualCreate: () => void;
}

export const MobileLayout: React.FC<Props> = ({
  onSelectEvent,
  onOpenManualCreate,
}) => {
  const {
    preferences,
    allEnrichedEvents,
    subscribedEvents,
    urgentEvents,
    livestreamCodeEvents,
    syncStatus,
    reconcileSummary,
    refreshData,
    exportBatchIcs,
    toggleGameSubscribed,
    setSubscribedGames,
    toggleDevSampleMode,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<MobileTab>('timeline');
  const [settingsSubTab, setSettingsSubTab] = useState<'reminders' | 'general'>('reminders');
  const [filterGame, setFilterGame] = useState<GameId | 'all'>('all');
  const [filterCategory, setFilterCategory] = useState<EventCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const sortedTimelineEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = subscribedEvents.filter((item) => {
      if (item.timing.phase === 'expired' && !item.timing.hasRedeemArchive) {
        return false;
      }
      if (filterGame !== 'all' && item.event.gameId !== filterGame) return false;
      if (filterCategory !== 'all' && item.event.category !== filterCategory) return false;
      if (q) {
        const g = GAME_META_MAP[item.event.gameId];
        const hay = [
          item.event.title,
          g.name,
          g.shortName,
          item.event.notes ?? '',
          ...(item.event.redeemCodes ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const groupRank = (item: EnrichedEvent): number => {
      if (item.isCompleted) return 5;
      if (item.timing.urgency === 'critical') return 0;
      if (item.timing.urgency === 'soon') return 1;
      if (item.timing.phase === 'active') return 2;
      if (item.timing.phase === 'upcoming') return 3;
      return 4;
    };

    return list.sort((a, b) => {
      const ra = groupRank(a);
      const rb = groupRank(b);
      if (ra !== rb) return ra - rb;
      if (a.timing.remainingMs !== b.timing.remainingMs) {
        return a.timing.remainingMs - b.timing.remainingMs;
      }
      return a.timing.endMs - b.timing.endMs;
    });
  }, [subscribedEvents, filterGame, filterCategory, searchQuery]);

  const activeCountByGame = useMemo(() => {
    const map = new Map<GameId, number>();
    for (const item of allEnrichedEvents) {
      if (!item.isCompleted && item.timing.phase !== 'expired') {
        map.set(item.event.gameId, (map.get(item.event.gameId) ?? 0) + 1);
      }
    }
    return map;
  }, [allEnrichedEvents]);

  const tabTitle: Record<MobileTab, string> = {
    timeline: '活动时间轴',
    urgent: '紧急提醒',
    library: '我的游戏库',
    settings: '提醒与设置',
  };

  const criticalUrgent = urgentEvents.filter((e) => e.timing.urgency === 'critical');
  const soonUrgent = urgentEvents.filter((e) => e.timing.urgency === 'soon');

  return (
    <div className="flex h-full w-full flex-col bg-canvas">
      <header className="safe-pt sticky top-0 z-20 shrink-0 border-b border-line bg-surface/95 backdrop-blur">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img src="./icon.svg" alt="" className="h-6 w-6 rounded-md" />
            <div>
              <h1 className="text-base font-bold leading-tight text-ink">
                {tabTitle[activeTab]}
              </h1>
              <div className="font-mono text-[10px] text-ink-muted">
                UTC+8 北京时间
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshData(false)}
              disabled={syncStatus.state === 'loading'}
              className="rounded-xl border border-line bg-subtle p-2 text-ink-secondary active:scale-95 disabled:opacity-50"
              aria-label="刷新活动数据"
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  syncStatus.state === 'loading' ? 'animate-spin' : ''
                }`}
              />
            </button>
            <button
              type="button"
              onClick={onOpenManualCreate}
              className="inline-flex items-center gap-1 rounded-xl bg-brand px-3 py-2 text-xs font-semibold text-white active:scale-95"
              aria-label="手动录入活动"
            >
              <Plus className="h-4 w-4" />
              <span>录入</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-3.5 pb-6 pt-3">
        {activeTab === 'timeline' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索活动、商店或兑换码..."
                className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-8 text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setFilterGame('all')}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                  filterGame === 'all'
                    ? 'border-brand bg-brand-soft text-brand'
                    : 'border-line bg-surface text-ink-secondary'
                }`}
              >
                全部已订
              </button>
              {preferences.subscribedGames.map((gid) => {
                const meta = GAME_META_MAP[gid];
                const active = filterGame === gid;
                return (
                  <button
                    key={gid}
                    type="button"
                    onClick={() => setFilterGame(active ? 'all' : gid)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                      active
                        ? 'border-brand bg-brand-soft text-brand'
                        : 'border-line bg-surface text-ink-secondary'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: meta.accent }}
                    />
                    <span>{meta.shortName}</span>
                  </button>
                );
              })}
            </div>

            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setFilterCategory('all')}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  filterCategory === 'all'
                    ? 'bg-ink text-canvas'
                    : 'bg-subtle text-ink-secondary'
                }`}
              >
                全部类型
              </button>
              {CATEGORIES_REGISTRY.map((cat) => {
                const active = filterCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFilterCategory(active ? 'all' : cat.id)}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                      active
                        ? 'bg-ink text-canvas'
                        : 'bg-subtle text-ink-secondary'
                    }`}
                  >
                    {cat.shortLabel}
                  </button>
                );
              })}
            </div>

            {subscribedEvents.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-line bg-surface p-6 text-center">
                <Database className="mx-auto h-9 w-9 text-brand" />
                <h2 className="mt-3 text-sm font-semibold text-ink">
                  等待活动数据同步
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {syncStatus.message}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void refreshData(false)}
                    className="rounded-xl border border-line bg-subtle px-3.5 py-2 text-xs font-semibold text-ink"
                  >
                    重试同步
                  </button>
                  {import.meta.env.DEV && !preferences.devSampleMode && (
                    <button
                      type="button"
                      onClick={() => void toggleDevSampleMode(true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-500"
                    >
                      <FlaskConical className="h-3.5 w-3.5" />
                      <span>开启调试样例</span>
                    </button>
                  )}
                </div>
              </div>
            ) : sortedTimelineEvents.length === 0 ? (
              <div className="rounded-2xl border border-line bg-surface p-8 text-center text-xs text-ink-muted">
                当前筛选条件下暂无活动
              </div>
            ) : (
              <>
                <div className="px-1 text-[11px] text-ink-muted">
                  左滑卡片快捷标记「已完成」· 点击兑换码一键复制
                </div>
                <div className="space-y-2.5">
                  {sortedTimelineEvents.map((item) => (
                    <SwipeableEventCard
                      key={item.event.id}
                      item={item}
                      onSelect={onSelectEvent}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'urgent' && (
          <div className="space-y-4">
            {/* Quick anti-kill action bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface p-3">
              <div className="flex items-center gap-2 text-xs">
                <BellRing className="h-4 w-4 text-brand" />
                <div>
                  <div className="font-semibold text-ink">
                    已排程 {reconcileSummary?.scheduledCount ?? 0} 条本地闹钟
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    {reconcileSummary?.degradedToInexact
                      ? '精确闹钟未开启（非精确模式）'
                      : '防杀后台建议同时导出 .ics'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => exportBatchIcs('urgent')}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>导出 .ics</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsSubTab('reminders');
                    setActiveTab('settings');
                  }}
                  className="rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-xs font-medium text-ink"
                >
                  管理权限
                </button>
              </div>
            </div>

            {livestreamCodeEvents.length > 0 && (
              <section className="rounded-2xl border border-amber-500/30 bg-surface p-3.5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Radio className="h-4 w-4 text-amber-500" />
                  <span>前瞻兑换码（点按复制）</span>
                </div>
                <div className="space-y-2.5">
                  {livestreamCodeEvents.map((item) => {
                    const game = GAME_META_MAP[item.event.gameId];
                    return (
                      <div
                        key={item.event.id}
                        onClick={() => onSelectEvent(item)}
                        className="rounded-xl bg-subtle/60 p-2.5"
                      >
                        <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-ink">
                          <GameAvatar gameId={item.event.gameId} size="xs" />
                          <span>{game.shortName}</span>
                          <span className="truncate font-normal text-ink-muted">
                            {item.event.title}
                          </span>
                        </div>
                        {item.event.notes && (
                          <p className="mb-2 text-[11px] text-ink-secondary">
                            {item.event.notes}
                          </p>
                        )}
                        {item.event.redeemCodes && (
                          <RedeemCodeList codes={item.event.redeemCodes} compact />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {criticalUrgent.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-rose-500">
                    24 小时内截止 / 停服（{criticalUrgent.length}）
                  </span>
                  <span className="text-[11px] text-ink-muted">左滑打卡</span>
                </div>
                {criticalUrgent.map((item) => (
                  <SwipeableEventCard
                    key={item.event.id}
                    item={item}
                    onSelect={onSelectEvent}
                  />
                ))}
              </section>
            )}

            {soonUrgent.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 text-xs font-semibold text-amber-500">
                  3 天内截止（{soonUrgent.length}）
                </div>
                {soonUrgent.map((item) => (
                  <SwipeableEventCard
                    key={item.event.id}
                    item={item}
                    onSelect={onSelectEvent}
                  />
                ))}
              </section>
            )}

            {urgentEvents.length === 0 && livestreamCodeEvents.length === 0 && (
              <div className="mt-8 rounded-2xl border border-line bg-surface p-8 text-center">
                <AlertTriangle className="mx-auto h-8 w-8 text-ink-muted" />
                <div className="mt-2.5 text-sm font-semibold text-ink">
                  暂无 3 天内紧迫截止活动
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  所有临期活动都已打卡或距截止时间充裕
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'library' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3">
              <div>
                <div className="text-xs font-semibold text-ink">
                  已订阅 {preferences.subscribedGames.length} / {ALL_GAME_IDS.length} 款游戏
                </div>
                <div className="text-[11px] text-ink-muted">
                  取消勾选后将从时间轴与提醒视图中隐藏
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  void setSubscribedGames(
                    preferences.subscribedGames.length === ALL_GAME_IDS.length
                      ? []
                      : [...ALL_GAME_IDS],
                  )
                }
                className="rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-xs font-medium text-brand"
              >
                {preferences.subscribedGames.length === ALL_GAME_IDS.length
                  ? '全部取消'
                  : '一键全选'}
              </button>
            </div>

            {GAME_GROUPS.map((grp) => (
              <section key={grp.id} className="space-y-2">
                <h2 className="px-1 text-xs font-semibold text-ink-muted">
                  {grp.label}
                </h2>
                <div className="grid grid-cols-2 gap-2.5">
                  {grp.games.map((g) => {
                    const checked = preferences.subscribedGames.includes(g.id);
                    const activeCount = activeCountByGame.get(g.id) ?? 0;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => void toggleGameSubscribed(g.id)}
                        className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-colors active:scale-[0.98] ${
                          checked
                            ? 'border-brand bg-surface'
                            : 'border-line bg-surface/60 opacity-65'
                        }`}
                      >
                        <GameAvatar gameId={g.id} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-ink">
                            {g.shortName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {activeCount > 0 ? `${activeCount} 项进行中` : '暂无进行中'}
                          </div>
                        </div>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            checked
                              ? 'border-brand bg-brand text-white'
                              : 'border-line-strong bg-subtle text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-line bg-subtle p-1">
              <button
                type="button"
                onClick={() => setSettingsSubTab('reminders')}
                className={`rounded-xl py-2 text-xs font-semibold transition-colors ${
                  settingsSubTab === 'reminders'
                    ? 'bg-surface text-brand shadow-sm'
                    : 'text-ink-secondary'
                }`}
              >
                防漏提醒与防杀后台
              </button>
              <button
                type="button"
                onClick={() => setSettingsSubTab('general')}
                className={`rounded-xl py-2 text-xs font-semibold transition-colors ${
                  settingsSubTab === 'general'
                    ? 'bg-surface text-brand shadow-sm'
                    : 'text-ink-secondary'
                }`}
              >
                主题、数据源与备份
              </button>
            </div>

            {settingsSubTab === 'reminders' ? <ReminderCenterPanel /> : <SettingsPanel />}
          </div>
        )}
      </main>

      <nav
        className="safe-pb sticky bottom-0 z-20 shrink-0 border-t border-line bg-surface/95 backdrop-blur"
        aria-label="底部导航"
      >
        <div className="grid grid-cols-4">
          {(
            [
              {
                id: 'timeline',
                label: '时间轴',
                icon: CalendarClock,
                badge: 0,
              },
              {
                id: 'urgent',
                label: '紧急提醒',
                icon: AlertTriangle,
                badge: urgentEvents.length,
              },
              {
                id: 'library',
                label: '游戏库',
                icon: Gamepad2,
                badge: 0,
              },
              {
                id: 'settings',
                label: '设置',
                icon: Settings,
                badge: 0,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-brand' : 'text-ink-muted'
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" />
                  {tab.badge > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[10px] font-bold text-white">
                      {tab.badge > 9 ? '9+' : tab.badge}
                    </span>
                  )}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
