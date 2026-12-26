import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GameId } from '@gacha-calendar/shared';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Radio,
} from 'lucide-react';
import { CATEGORY_META_MAP } from '@/config/categories';
import { GAME_META_MAP, GAMES_REGISTRY } from '@/config/games';
import {
  getBeijingDateParts,
  getBeijingDayStartMs,
  MS_DAY,
} from '@/services/time';
import { useAppStore, type EnrichedEvent } from '@/stores/useAppStore';
import { GameAvatar } from '@/components/shared/GameBadge';

interface Props {
  events: EnrichedEvent[];
  onSelectEvent: (item: EnrichedEvent) => void;
}

const HORIZON_OPTIONS = [
  { days: 14, label: '14 天', dayWidth: 68 },
  { days: 30, label: '30 天', dayWidth: 46 },
  { days: 45, label: '45 天', dayWidth: 36 },
] as const;

export const DesktopGantt: React.FC<Props> = ({ events, onSelectEvent }) => {
  const { nowMs, preferences, toggleComplete } = useAppStore();
  const [horizonIdx, setHorizonIdx] = useState(1); // default 30d
  const [collapsedGames, setCollapsedGames] = useState<Set<GameId>>(() => new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  const horizon = HORIZON_OPTIONS[horizonIdx];
  const PAST_DAYS = 3;
  const totalDays = PAST_DAYS + horizon.days;

  const todayStartMs = getBeijingDayStartMs(nowMs);
  const windowStartMs = todayStartMs - PAST_DAYS * MS_DAY;
  const windowEndMs = windowStartMs + totalDays * MS_DAY;
  const timelineWidthPx = totalDays * horizon.dayWidth;

  const nowOffsetPx = ((nowMs - windowStartMs) / MS_DAY) * horizon.dayWidth;

  const days = useMemo(() => {
    const arr: Array<{
      ms: number;
      monthDay: string;
      weekday: string;
      isWeekend: boolean;
      isToday: boolean;
    }> = [];
    for (let i = 0; i < totalDays; i++) {
      const ms = windowStartMs + i * MS_DAY;
      const p = getBeijingDateParts(ms);
      arr.push({
        ms,
        monthDay: `${p.month}/${p.day}`,
        weekday: p.weekdayLabel,
        isWeekend: p.weekdayIndex === 0 || p.weekdayIndex === 6,
        isToday: ms === todayStartMs,
      });
    }
    return arr;
  }, [totalDays, windowStartMs, todayStartMs]);

  const scrollToToday = () => {
    const el = scrollRef.current;
    if (!el) return;
    const target = Math.max(0, nowOffsetPx - 140);
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, nowOffsetPx - 120);
  }, [horizonIdx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Group events by subscribed game order; sink completed items to bottom of each game lane
  const gameRows = useMemo(() => {
    const map = new Map<GameId, EnrichedEvent[]>();
    for (const item of events) {
      // Include items intersecting [windowStartMs, windowEndMs] OR livestreams with redeem codes
      const intersects =
        item.timing.endMs > windowStartMs && item.timing.startMs < windowEndMs;
      if (!intersects) continue;
      const bucket = map.get(item.event.gameId) ?? [];
      bucket.push(item);
      map.set(item.event.gameId, bucket);
    }

    return GAMES_REGISTRY.filter((g) => preferences.subscribedGames.includes(g.id))
      .map((game) => {
        const list = (map.get(game.id) ?? []).slice().sort((a, b) => {
          if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
          const rank = (u: string) => (u === 'critical' ? 0 : u === 'soon' ? 1 : 2);
          const ra = rank(a.timing.urgency);
          const rb = rank(b.timing.urgency);
          if (ra !== rb) return ra - rb;
          return a.timing.endMs - b.timing.endMs;
        });
        return { game, items: list };
      })
      .filter((row) => row.items.length > 0);
  }, [events, preferences.subscribedGames, windowStartMs, windowEndMs]);

  const toggleCollapse = (gameId: GameId) => {
    setCollapsedGames((prev) => {
      const next = new Set(prev);
      if (next.has(gameId)) next.delete(gameId);
      else next.add(gameId);
      return next;
    });
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      {/* Gantt toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-ink-secondary">
          <span className="font-semibold text-ink">横向甘特图时间轴</span>
          <span className="text-ink-muted">·</span>
          <span>按北京时间（UTC+8）分日</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-subtle p-0.5 text-xs">
            {HORIZON_OPTIONS.map((opt, idx) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setHorizonIdx(idx)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  idx === horizonIdx
                    ? 'bg-surface text-brand shadow-sm'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={scrollToToday}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-xs font-medium text-ink hover:border-brand"
          >
            <Compass className="h-3.5 w-3.5 text-brand" />
            <span>今天</span>
          </button>
        </div>
      </div>

      {/* Scrollable timeline matrix */}
      {gameRows.length === 0 ? (
        <div className="px-6 py-14 text-center text-sm text-ink-muted">
          当前筛选条件与时间窗内暂无活动。可调整左侧筛选或切换「状态分组列表」查看。
        </div>
      ) : (
        <div ref={scrollRef} className="relative overflow-x-auto">
          <div style={{ width: 196 + timelineWidthPx }}>
            {/* Sticky Date Header Row */}
            <div className="sticky top-0 z-20 flex border-b border-line bg-surface">
              <div className="sticky left-0 z-30 flex w-[196px] shrink-0 items-center border-r border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink-muted">
                游戏分组（可折叠）
              </div>
              <div className="relative flex" style={{ width: timelineWidthPx }}>
                {days.map((d) => (
                  <div
                    key={d.ms}
                    style={{
                      width: horizon.dayWidth,
                      backgroundColor: d.isToday
                        ? 'var(--gantt-today-tint)'
                        : d.isWeekend
                          ? 'var(--gantt-weekend)'
                          : undefined,
                    }}
                    className="flex shrink-0 flex-col items-center justify-center border-r border-line/60 py-1.5"
                  >
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        d.isToday ? 'text-brand' : 'text-ink'
                      }`}
                    >
                      {d.monthDay}
                    </span>
                    <span
                      className={`text-[10px] ${
                        d.isToday ? 'font-semibold text-brand' : 'text-ink-muted'
                      }`}
                    >
                      {d.isToday ? '今天' : d.weekday}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Game Rows */}
            <div className="relative divide-y divide-line">
              {gameRows.map(({ game, items }) => {
                const isCollapsed = collapsedGames.has(game.id);
                const urgentCount = items.filter(
                  (i) =>
                    !i.isCompleted &&
                    (i.timing.urgency === 'critical' || i.timing.urgency === 'soon'),
                ).length;

                return (
                  <div key={game.id} className="flex">
                    {/* Sticky Left Game Label */}
                    <button
                      type="button"
                      onClick={() => toggleCollapse(game.id)}
                      className="sticky left-0 z-10 flex w-[196px] shrink-0 items-start gap-2.5 border-r border-line bg-surface px-3 py-3 text-left transition-colors hover:bg-subtle/60"
                    >
                      <span className="mt-1 text-ink-muted">
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <GameAvatar gameId={game.id} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-ink">
                          {game.shortName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-muted">
                          <span>{items.length} 项</span>
                          {urgentCount > 0 && (
                            <span className="rounded bg-rose-500/15 px-1 text-[10px] font-semibold text-rose-500">
                              {urgentCount} 紧急
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {/* Timeline Lanes */}
                    <div
                      className="relative"
                      style={{ width: timelineWidthPx }}
                    >
                      {/* Background day grid */}
                      <div className="pointer-events-none absolute inset-0 flex">
                        {days.map((d) => (
                          <div
                            key={d.ms}
                            style={{
                              width: horizon.dayWidth,
                              backgroundColor: d.isToday
                                ? 'var(--gantt-today-tint)'
                                : d.isWeekend
                                  ? 'var(--gantt-weekend)'
                                  : undefined,
                            }}
                            className="h-full shrink-0 border-r border-line/40"
                          />
                        ))}
                      </div>

                      {/* NOW Vertical Line */}
                      {nowOffsetPx >= 0 && nowOffsetPx <= timelineWidthPx && (
                        <div
                          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-brand/85"
                          style={{ left: nowOffsetPx }}
                        />
                      )}

                      {isCollapsed ? (
                        <div className="flex h-12 items-center px-4 text-xs text-ink-muted">
                          已折叠（共 {items.length} 项活动，点击左侧展开）
                        </div>
                      ) : (
                        <div className="relative space-y-1.5 py-2.5">
                          {items.map((item) => {
                            const { event, isCompleted, timing } = item;
                            const cat = CATEGORY_META_MAP[event.category];
                            const gameMeta = GAME_META_MAP[event.gameId];

                            const clampedStart = Math.max(timing.startMs, windowStartMs);
                            const clampedEnd = Math.min(timing.endMs, windowEndMs);
                            const leftPx =
                              ((clampedStart - windowStartMs) / MS_DAY) * horizon.dayWidth;
                            const rawWidthPx =
                              ((clampedEnd - clampedStart) / MS_DAY) * horizon.dayWidth;
                            const widthPx = Math.max(rawWidthPx, 118);
                            const barLeft = Math.min(leftPx, Math.max(0, timelineWidthPx - widthPx));

                            const startsBefore = timing.startMs < windowStartMs;
                            const endsAfter = timing.endMs > windowEndMs;
                            const isUrgent =
                              !isCompleted &&
                              (timing.urgency === 'critical' || timing.urgency === 'soon');

                            return (
                              <div key={event.id} className="relative h-9">
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => onSelectEvent(item)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      onSelectEvent(item);
                                    }
                                  }}
                                  style={{
                                    left: barLeft,
                                    width: widthPx,
                                    borderLeftColor: isCompleted
                                      ? 'var(--border-strong)'
                                      : timing.urgency === 'critical'
                                        ? '#E11D48'
                                        : timing.urgency === 'soon'
                                          ? '#D97706'
                                          : cat.color,
                                  }}
                                  className={`group absolute top-0.5 flex h-8 cursor-pointer items-center gap-1.5 overflow-hidden border border-l-[3px] px-2 text-xs transition-all hover:z-20 hover:shadow-card ${
                                    startsBefore ? 'rounded-r-lg' : endsAfter ? 'rounded-l-lg' : 'rounded-lg'
                                  } ${
                                    isCompleted
                                      ? 'border-line bg-subtle/50 text-ink-muted opacity-55'
                                      : isUrgent
                                        ? 'border-amber-500/40 bg-elevated text-ink'
                                        : 'border-line bg-elevated text-ink hover:border-line-strong'
                                  }`}
                                  title={`${gameMeta.shortName} · ${event.title}（${timing.countdownLabel}）`}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void toggleComplete(event.id);
                                    }}
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                      isCompleted
                                        ? 'border-emerald-500 bg-emerald-500 text-white'
                                        : 'border-line-strong bg-surface text-transparent hover:border-brand group-hover:text-ink-muted'
                                    }`}
                                    aria-label={isCompleted ? '取消完成' : '标记完成'}
                                    title={isCompleted ? '取消完成' : '快速打卡完成'}
                                  >
                                    <Check className="h-3 w-3" />
                                  </button>

                                  <span
                                    className="shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold"
                                    style={{
                                      backgroundColor: cat.softBg,
                                      color: cat.color,
                                    }}
                                  >
                                    {cat.shortLabel}
                                  </span>

                                  <span
                                    className={`min-w-0 flex-1 truncate font-medium ${
                                      isCompleted ? 'line-through' : ''
                                    }`}
                                  >
                                    {event.title}
                                  </span>

                                  {event.redeemCodes && event.redeemCodes.length > 0 && (
                                    <Radio className="h-3 w-3 shrink-0 text-amber-500" />
                                  )}

                                  <span
                                    className={`shrink-0 font-mono text-[10px] font-semibold ${
                                      isCompleted
                                        ? 'text-emerald-500'
                                        : timing.urgency === 'critical'
                                          ? 'text-rose-500'
                                          : timing.urgency === 'soon'
                                            ? 'text-amber-500'
                                            : 'text-ink-muted'
                                    }`}
                                  >
                                    {isCompleted ? '已完成' : timing.countdownLabel}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
