import React from 'react';
import {
  Bell,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_META_MAP } from '@/config/categories';
import { GAME_META_MAP } from '@/config/games';
import { formatBeijingFull } from '@/services/time';
import { useAppStore, type EnrichedEvent } from '@/stores/useAppStore';
import { CategoryBadge } from './CategoryBadge';
import { EventBannerFallback } from './GameBadge';
import { RedeemCodeList } from './RedeemCodeList';

interface Props {
  item: EnrichedEvent | null;
  onClose: () => void;
  onEditManual: (item: EnrichedEvent) => void;
}

export const EventDetailModal: React.FC<Props> = ({
  item,
  onClose,
  onEditManual,
}) => {
  const {
    toggleComplete,
    removeManual,
    exportSingleIcs,
    preferences,
    reconcileSummary,
  } = useAppStore();
  if (!item) return null;

  const { event, isCompleted, timing } = item;
  const game = GAME_META_MAP[event.gameId];
  const cat = CATEGORY_META_MAP[event.category];
  const reminderPref = preferences.reminders[event.category];

  const scheduledEntry = reconcileSummary?.ledger.find((l) =>
    l.eventIds.includes(event.id),
  );

  const handleDelete = async () => {
    await removeManual(event.id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] md:items-center md:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={event.title}
    >
      <div
        className="safe-pb max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-float md:max-w-lg md:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryBadge category={event.category} />
            {event.isManual && (
              <span className="rounded-md bg-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary">
                手动录入
              </span>
            )}
            {timing.isEstimatedEnd && (
              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                结束时间预计
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
            aria-label="关闭详情"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <EventBannerFallback
          gameId={event.gameId}
          title={event.title}
          bannerUrl={event.bannerUrl}
        />

        <div className="mt-4">
          <div className="text-xs font-medium text-ink-muted">{game.name}</div>
          <h2 className="mt-0.5 text-lg font-semibold leading-snug text-ink">
            {event.title}
          </h2>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-line bg-subtle/60 p-3.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-ink-secondary">
              <Clock className="h-4 w-4 text-ink-muted" />
              当前状态
            </span>
            <span
              className={`font-semibold ${
                isCompleted
                  ? 'text-emerald-500'
                  : timing.urgency === 'critical'
                    ? 'text-rose-500'
                    : timing.urgency === 'soon'
                      ? 'text-amber-500'
                      : 'text-ink'
              }`}
            >
              {isCompleted ? '已完成打卡' : timing.countdownLabel}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>开始（UTC+8）</span>
            <span className="font-mono text-ink">
              {formatBeijingFull(timing.startMs)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>
              {event.category === 'livestream'
                ? '直播结束（UTC+8）'
                : timing.isEstimatedEnd
                  ? '预计结束（UTC+8）'
                  : '截止（UTC+8）'}
            </span>
            <span className="font-mono text-ink">
              {formatBeijingFull(timing.endMs)}
            </span>
          </div>
        </div>

        {event.category === 'livestream' &&
          event.redeemCodes &&
          event.redeemCodes.length > 0 && (
            <div className="mt-4 rounded-xl border border-line bg-surface p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">
                  前瞻兑换码（点击一键复制）
                </span>
                <span className="text-[11px] text-ink-muted">
                  有效期以备注与官方公告为准
                </span>
              </div>
              <RedeemCodeList codes={event.redeemCodes} />
            </div>
          )}

        {event.notes && (
          <div className="mt-4 rounded-xl border border-line bg-surface p-3.5 text-sm leading-relaxed text-ink-secondary">
            <div className="mb-1 text-xs font-semibold text-ink-muted">备注说明</div>
            {event.notes}
          </div>
        )}

        {/* Live local alarm schedule status */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3.5 py-2.5 text-xs text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5 text-brand" />
            <span>本地定时提醒</span>
          </span>
          <span className="font-medium text-ink">
            {isCompleted
              ? '已打卡并撤销闹钟'
              : scheduledEntry
                ? `${scheduledEntry.status === 'delivered' ? '已送达' : '已排程'} · ${formatBeijingFull(scheduledEntry.triggerAtMs)}`
                : !reminderPref.enabled
                  ? '该类型已关闭提醒'
                  : cat.reminderAnchor === 'immediate'
                    ? '发现兑换码立即提醒'
                    : '已在提醒窗口内或无需排程'}
          </span>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleComplete(event.id)}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
              isCompleted
                ? 'border border-line bg-subtle text-ink hover:bg-elevated'
                : 'bg-brand text-white hover:opacity-90'
            }`}
          >
            {isCompleted ? (
              <>
                <Circle className="h-4 w-4" />
                <span>撤销已完成</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>标记已完成</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => exportSingleIcs(event)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm font-medium text-ink hover:border-brand hover:bg-subtle"
            title="导出到系统日历作为防杀后台兜底提醒"
          >
            <CalendarPlus className="h-4 w-4 text-brand" />
            <span>.ics</span>
          </button>

          {event.sourceUrl && (
            <a
              href={event.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm font-medium text-ink hover:bg-subtle"
            >
              <span>公告</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          {event.isManual && (
            <>
              <button
                type="button"
                onClick={() => onEditManual(item)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-medium text-ink hover:bg-subtle"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>编辑</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-sm font-medium text-rose-500 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>删除</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
