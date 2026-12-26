import React, { useRef, useState } from 'react';
import { Check, CheckCircle2, RotateCcw } from 'lucide-react';
import { CATEGORY_META_MAP } from '@/config/categories';
import { GAME_META_MAP } from '@/config/games';
import { formatBeijingShort } from '@/services/time';
import { useAppStore, type EnrichedEvent } from '@/stores/useAppStore';
import { CategoryBadge } from '@/components/shared/CategoryBadge';
import { GameAvatar } from '@/components/shared/GameBadge';
import { RedeemCodeList } from '@/components/shared/RedeemCodeList';

interface Props {
  item: EnrichedEvent;
  onSelect: (item: EnrichedEvent) => void;
}

const SWIPE_TRIGGER_PX = 72;
const MAX_SWIPE_PX = 108;

export const SwipeableEventCard: React.FC<Props> = ({ item, onSelect }) => {
  const { toggleComplete } = useAppStore();
  const { event, isCompleted, timing } = item;
  const game = GAME_META_MAP[event.gameId];
  const cat = CATEGORY_META_MAP[event.category];

  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null }>({
    x: 0,
    y: 0,
    locked: null,
  });
  const didSwipeRef = useRef(false);

  const begin = (x: number, y: number) => {
    startRef.current = { x, y, locked: null };
    didSwipeRef.current = false;
    setDragging(true);
  };

  const move = (x: number, y: number) => {
    const dx = x - startRef.current.x;
    const dy = y - startRef.current.y;

    if (startRef.current.locked === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      startRef.current.locked = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }

    if (startRef.current.locked !== 'x') return;

    // Allow smooth left swipe only
    if (dx < 0) {
      didSwipeRef.current = true;
      const clamped = Math.max(-MAX_SWIPE_PX, dx);
      setOffsetX(clamped);
    } else {
      setOffsetX(0);
    }
  };

  const end = () => {
    setDragging(false);
    if (offsetX <= -SWIPE_TRIGGER_PX) {
      void toggleComplete(event.id);
    }
    setOffsetX(0);
    startRef.current.locked = null;
  };

  const accentBorderColor = isCompleted
    ? 'var(--border-strong)'
    : timing.urgency === 'critical'
      ? '#E11D48'
      : timing.urgency === 'soon'
        ? '#D97706'
        : cat.color;

  const reachedTrigger = offsetX <= -SWIPE_TRIGGER_PX;

  return (
    <div className="relative overflow-hidden rounded-2xl">
      {/* Left-swipe reveal action backdrop */}
      <div
        className={`absolute inset-0 flex items-center justify-end px-5 transition-colors ${
          isCompleted
            ? reachedTrigger
              ? 'bg-slate-600 text-white'
              : 'bg-subtle text-ink-secondary'
            : reachedTrigger
              ? 'bg-emerald-600 text-white'
              : 'bg-emerald-500/20 text-emerald-500'
        }`}
        aria-hidden="true"
      >
        <div className="flex flex-col items-center gap-0.5 text-xs font-semibold">
          {isCompleted ? (
            <>
              <RotateCcw className="h-4 w-4" />
              <span>{reachedTrigger ? '松手撤销' : '左滑撤销'}</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4" />
              <span>{reachedTrigger ? '松手完成' : '左滑完成'}</span>
            </>
          )}
        </div>
      </div>

      {/* Foreground draggable card */}
      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) begin(t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (t) move(t.clientX, t.clientY);
        }}
        onTouchEnd={end}
        onTouchCancel={end}
        onClick={() => {
          if (didSwipeRef.current) {
            didSwipeRef.current = false;
            return;
          }
          onSelect(item);
        }}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
          borderLeftColor: accentBorderColor,
        }}
        className={`relative select-none rounded-2xl border border-l-[3.5px] bg-surface p-3.5 shadow-card ${
          isCompleted
            ? 'border-line opacity-60'
            : timing.urgency === 'critical'
              ? 'border-rose-500/40'
              : timing.urgency === 'soon'
                ? 'border-amber-500/40'
                : 'border-line'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <GameAvatar gameId={event.gameId} size="sm" />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-ink-secondary">
                {game.shortName}
              </span>
              <CategoryBadge category={event.category} compact />
              {event.isManual && (
                <span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] text-ink-muted">
                  手动
                </span>
              )}
              {timing.isEstimatedEnd && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-500">
                  预计
                </span>
              )}
            </div>

            <h3
              className={`mt-1 text-sm font-semibold leading-snug text-ink ${
                isCompleted ? 'line-through text-ink-muted' : ''
              }`}
            >
              {event.title}
            </h3>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-[11px] text-ink-muted">
                {formatBeijingShort(timing.startMs)} → {formatBeijingShort(timing.endMs)}
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                  isCompleted
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : timing.urgency === 'critical'
                      ? 'bg-rose-500/15 text-rose-500'
                      : timing.urgency === 'soon'
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-subtle text-ink-secondary'
                }`}
              >
                {isCompleted ? '已完成' : timing.countdownLabel}
              </span>
            </div>

            {event.notes && (
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                {event.notes}
              </p>
            )}

            {event.category === 'livestream' &&
              event.redeemCodes &&
              event.redeemCodes.length > 0 && (
                <div className="mt-2.5">
                  <RedeemCodeList codes={event.redeemCodes} compact />
                </div>
              )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void toggleComplete(event.id);
            }}
            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isCompleted
                ? 'border-emerald-500 bg-emerald-500 text-white'
                : 'border-line-strong bg-subtle text-transparent active:scale-95'
            }`}
            aria-label={isCompleted ? '撤销已完成' : '标记已完成'}
          >
            <Check className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
