import React, { useMemo, useState } from 'react';
import type { EventCategory } from '@gacha-calendar/shared';
import {
  AlertCircle,
  CalendarPlus,
  Check,
  Database,
  FlaskConical,
  GanttChart,
  LayoutList,
  Plus,
  Radio,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { GAME_META_MAP } from '@/config/games';
import { useAppStore, type EnrichedEvent } from '@/stores/useAppStore';
import { GameAvatar } from '@/components/shared/GameBadge';
import { RedeemCodeList } from '@/components/shared/RedeemCodeList';
import { ReminderCenterPanel } from '@/components/shared/ReminderCenterPanel';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { DesktopGantt } from './DesktopGantt';
import { DesktopListSections } from './DesktopListSections';
import { DesktopSidebar, type StatusFilter } from './DesktopSidebar';

interface Props {
  onSelectEvent: (item: EnrichedEvent) => void;
  onOpenManualCreate: () => void;
}

export const DesktopLayout: React.FC<Props> = ({
  onSelectEvent,
  onOpenManualCreate,
}) => {
  const {
    subscribedEvents,
    urgentEvents,
    livestreamCodeEvents,
    syncStatus,
    preferences,
    refreshData,
    toggleComplete,
    toggleDevSampleMode,
    exportBatchIcs,
  } = useAppStore();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedCategories, setSelectedCategories] = useState<Set<EventCategory>>(
    () => new Set(),
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'gantt' | 'list'>('gantt');
  const [drawerMode, setDrawerMode] = useState<'none' | 'settings' | 'reminders'>('none');

  const toggleCategory = (cat: EventCategory) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscribedEvents.filter((item) => {
      if (selectedCategories.size > 0 && !selectedCategories.has(item.event.category)) {
        return false;
      }
      if (statusFilter === 'active') {
        if (item.isCompleted || item.timing.phase !== 'active') return false;
      } else if (statusFilter === 'ending_soon') {
        if (
          item.isCompleted ||
          (item.timing.urgency !== 'critical' && item.timing.urgency !== 'soon')
        ) {
          return false;
        }
      } else if (statusFilter === 'upcoming') {
        if (item.isCompleted || item.timing.phase !== 'upcoming') return false;
      } else if (statusFilter === 'completed') {
        if (!item.isCompleted) return false;
      } else {
        if (item.timing.phase === 'expired' && !item.timing.hasRedeemArchive) {
          return false;
        }
      }

      if (q) {
        const game = GAME_META_MAP[item.event.gameId];
        const haystack = [
          item.event.title,
          game.name,
          game.shortName,
          item.event.notes ?? '',
          ...(item.event.redeemCodes ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [subscribedEvents, selectedCategories, statusFilter, searchQuery]);

  const hasAnyEvents = subscribedEvents.length > 0;

  return (
    <div className="flex h-full w-full overflow-hidden bg-canvas">
      <DesktopSidebar
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        selectedCategories={selectedCategories}
        onToggleCategory={toggleCategory}
        onResetCategories={() => setSelectedCategories(new Set())}
        onOpenManualCreate={onOpenManualCreate}
        onOpenReminders={() => setDrawerMode('reminders')}
        onOpenSettings={() => setDrawerMode('settings')}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line bg-surface px-6 py-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索活动、游戏、商店或兑换码..."
              className="w-full rounded-xl border border-line bg-subtle py-2 pl-9 pr-8 text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden text-xs text-ink-muted xl:inline">
              {syncStatus.message}
            </span>

            <button
              type="button"
              onClick={() => exportBatchIcs('all')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 py-1.5 text-xs font-medium text-ink hover:border-brand"
              title="一键导出全部未完成活动为 .ics 系统日历文件"
            >
              <CalendarPlus className="h-3.5 w-3.5 text-brand" />
              <span>导出 .ics</span>
            </button>

            <div className="inline-flex rounded-xl border border-line bg-subtle p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('gantt')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  viewMode === 'gantt'
                    ? 'bg-surface text-brand shadow-sm'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                <GanttChart className="h-3.5 w-3.5" />
                <span>甘特图</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-surface text-brand shadow-sm'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                <span>分组列表</span>
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {!hasAnyEvents ? (
            <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-line bg-surface p-8 text-center shadow-card">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-subtle text-brand">
                <Database className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-ink">
                等待活动数据源就绪
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                {syncStatus.message}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void refreshData(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-subtle px-4 py-2 text-xs font-semibold text-ink hover:border-brand"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重试拉取</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenManualCreate}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>手动录入活动</span>
                </button>
                {import.meta.env.DEV && !preferences.devSampleMode && (
                  <button
                    type="button"
                    onClick={() => void toggleDevSampleMode(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-500 hover:bg-amber-500/20"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>加载开发调试样例</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {urgentEvents.length > 0 && statusFilter !== 'completed' && (
                <section className="rounded-2xl border border-amber-500/30 bg-surface p-4 shadow-card">
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <AlertCircle className="h-4 w-4 text-rose-500" />
                      <span>临期置顶提醒（24 小时 / 3 天内截止或维护）</span>
                      <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] text-rose-500">
                        {urgentEvents.length}
                      </span>
                    </div>
                    <span className="text-[11px] text-ink-muted">
                      勾选打卡后自动变灰沉底并撤销对应本地闹钟
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2 xl:grid-cols-3">
                    {urgentEvents.slice(0, 6).map((item) => {
                      const { event, timing } = item;
                      const game = GAME_META_MAP[event.gameId];
                      const isCritical = timing.urgency === 'critical';
                      return (
                        <div
                          key={event.id}
                          onClick={() => onSelectEvent(item)}
                          className="group flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-subtle/50 px-3 py-2.5 transition-colors hover:border-line-strong hover:bg-subtle"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleComplete(event.id);
                            }}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-line-strong bg-surface text-transparent transition-colors hover:border-brand group-hover:text-ink-muted"
                            title="标记已完成"
                            aria-label={`标记 ${event.title} 已完成`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <GameAvatar gameId={event.gameId} size="xs" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-ink">
                              {event.title}
                            </div>
                            <div className="text-[11px] text-ink-muted">
                              {game.shortName}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                              isCritical
                                ? 'bg-rose-500/15 text-rose-500'
                                : 'bg-amber-500/15 text-amber-500'
                            }`}
                          >
                            {timing.countdownLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {livestreamCodeEvents.length > 0 && (
                <section className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <Radio className="h-4 w-4 text-amber-500" />
                      <span>前瞻兑换码速查（点击一键复制）</span>
                    </div>
                    <span className="text-[11px] text-ink-muted">
                      直播结束后仍保留查阅，有效期请以备注为准
                    </span>
                  </div>
                  <div className="space-y-2">
                    {livestreamCodeEvents.map((item) => {
                      const game = GAME_META_MAP[item.event.gameId];
                      return (
                        <div
                          key={item.event.id}
                          onClick={() => onSelectEvent(item)}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl bg-subtle/50 px-3 py-2 hover:bg-subtle"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <GameAvatar gameId={item.event.gameId} size="xs" />
                            <span className="text-xs font-semibold text-ink">
                              {game.shortName}
                            </span>
                            <span className="truncate text-xs text-ink-secondary">
                              {item.event.notes ?? item.event.title}
                            </span>
                          </div>
                          {item.event.redeemCodes && (
                            <RedeemCodeList codes={item.event.redeemCodes} compact />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {viewMode === 'gantt' ? (
                <DesktopGantt events={filteredEvents} onSelectEvent={onSelectEvent} />
              ) : (
                <DesktopListSections
                  events={filteredEvents}
                  onSelectEvent={onSelectEvent}
                />
              )}
            </>
          )}
        </div>
      </main>

      {/* Slide-over Drawer for Settings or Reminder Center */}
      {drawerMode !== 'none' && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[2px]"
          onClick={() => setDrawerMode('none')}
          role="dialog"
          aria-modal="true"
          aria-label={drawerMode === 'reminders' ? '防漏提醒与防杀后台中心' : '设置与数据管理'}
        >
          <div
            className="flex h-full w-full max-w-2xl flex-col border-l border-line bg-canvas shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerMode('reminders')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    drawerMode === 'reminders'
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  防漏提醒与防杀后台
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerMode('settings')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    drawerMode === 'settings'
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  通用设置与备份
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDrawerMode('none')}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
                aria-label="关闭抽屉"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {drawerMode === 'reminders' ? <ReminderCenterPanel /> : <SettingsPanel />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
