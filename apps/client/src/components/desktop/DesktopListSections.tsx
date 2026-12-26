import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { GAME_META_MAP } from '@/config/games';
import { formatBeijingShort } from '@/services/time';
import { useAppStore, type EnrichedEvent } from '@/stores/useAppStore';
import { CategoryBadge } from '@/components/shared/CategoryBadge';
import { GameAvatar } from '@/components/shared/GameBadge';
import { RedeemCodeList } from '@/components/shared/RedeemCodeList';

interface Props {
  events: EnrichedEvent[];
  onSelectEvent: (item: EnrichedEvent) => void;
}

export const DesktopListSections: React.FC<Props> = ({ events, onSelectEvent }) => {
  const { toggleComplete } = useAppStore();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const sections = useMemo(() => {
    const endingSoon: EnrichedEvent[] = [];
    const active: EnrichedEvent[] = [];
    const upcoming: EnrichedEvent[] = [];
    const completed: EnrichedEvent[] = [];

    for (const item of events) {
      if (item.isCompleted) {
        completed.push(item);
      } else if (item.timing.urgency === 'critical' || item.timing.urgency === 'soon') {
        endingSoon.push(item);
      } else if (item.timing.phase === 'active') {
        active.push(item);
      } else if (item.timing.phase === 'upcoming') {
        upcoming.push(item);
      }
    }

    endingSoon.sort((a, b) => a.timing.remainingMs - b.timing.remainingMs);
    active.sort((a, b) => a.timing.endMs - b.timing.endMs);
    upcoming.sort((a, b) => a.timing.startMs - b.timing.startMs);

    return [
      { id: 'ending_soon', title: '即将结束 / 临近维护（≤3天）', items: endingSoon, tone: 'urgent' },
      { id: 'active', title: '进行中', items: active, tone: 'normal' },
      { id: 'upcoming', title: '即将开始', items: upcoming, tone: 'normal' },
      { id: 'completed', title: '已完成打卡（已沉底）', items: completed, tone: 'muted' },
    ].filter((s) => s.items.length > 0);
  }, [events]);

  const toggle = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (sections.length === 0) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-12 text-center text-sm text-ink-muted">
        当前筛选条件下暂无活动。
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {sections.map((sec) => {
        const isCollapsed = collapsed.has(sec.id);
        return (
          <section
            key={sec.id}
            className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
          >
            <button
              type="button"
              onClick={() => toggle(sec.id)}
              className="flex w-full items-center justify-between border-b border-line px-4 py-3 text-left hover:bg-subtle/50"
            >
              <div className="flex items-center gap-2">
                {isCollapsed ? (
                  <ChevronRight className="h-4 w-4 text-ink-muted" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-muted" />
                )}
                <span className="text-sm font-semibold text-ink">{sec.title}</span>
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold ${
                    sec.tone === 'urgent'
                      ? 'bg-rose-500/15 text-rose-500'
                      : 'bg-subtle text-ink-muted'
                  }`}
                >
                  {sec.items.length}
                </span>
              </div>
            </button>

            {!isCollapsed && (
              <div className="divide-y divide-line">
                {sec.items.map((item) => {
                  const { event, isCompleted, timing } = item;
                  const game = GAME_META_MAP[event.gameId];
                  return (
                    <div
                      key={event.id}
                      onClick={() => onSelectEvent(item)}
                      className={`flex cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-subtle/50 ${
                        isCompleted ? 'opacity-55' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleComplete(event.id);
                        }}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          isCompleted
                            ? 'border-emerald-500 bg-emerald-500 text-white'
                            : 'border-line-strong bg-surface text-transparent hover:border-brand'
                        }`}
                        aria-label={isCompleted ? '撤销完成' : '标记完成'}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>

                      <GameAvatar gameId={event.gameId} size="sm" />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-ink-muted">
                            {game.shortName}
                          </span>
                          <CategoryBadge category={event.category} compact />
                          <span
                            className={`truncate text-sm font-semibold text-ink ${
                              isCompleted ? 'line-through' : ''
                            }`}
                          >
                            {event.title}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                          <span className="font-mono">
                            {formatBeijingShort(timing.startMs)} →{' '}
                            {formatBeijingShort(timing.endMs)}
                          </span>
                          {event.notes && (
                            <span className="truncate">{event.notes}</span>
                          )}
                        </div>
                        {event.redeemCodes && event.redeemCodes.length > 0 && (
                          <div className="mt-2">
                            <RedeemCodeList codes={event.redeemCodes} compact />
                          </div>
                        )}
                      </div>

                      <div
                        className={`shrink-0 text-right font-mono text-xs font-semibold ${
                          isCompleted
                            ? 'text-emerald-500'
                            : timing.urgency === 'critical'
                              ? 'text-rose-500'
                              : timing.urgency === 'soon'
                                ? 'text-amber-500'
                                : 'text-ink-secondary'
                        }`}
                      >
                        {isCompleted ? '已完成' : timing.countdownLabel}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
