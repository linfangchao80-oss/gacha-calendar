import React, { useEffect, useState } from 'react';
import type { EventCategory, GameEvent, GameId } from '@gacha-calendar/shared';
import { X } from 'lucide-react';
import { CATEGORIES_REGISTRY } from '@/config/categories';
import { GAMES_REGISTRY } from '@/config/games';
import {
  formatBeijingIso,
  fromBeijingInputValue,
  MS_DAY,
  toBeijingInputValue,
} from '@/services/time';
import { useAppStore } from '@/stores/useAppStore';

interface Props {
  open: boolean;
  editingEvent: GameEvent | null;
  onClose: () => void;
}

export const ManualEventModal: React.FC<Props> = ({
  open,
  editingEvent,
  onClose,
}) => {
  const { saveManual } = useAppStore();
  const [gameId, setGameId] = useState<GameId>('genshin');
  const [category, setCategory] = useState<EventCategory>('event');
  const [title, setTitle] = useState('');
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [codesText, setCodesText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    if (editingEvent) {
      setGameId(editingEvent.gameId);
      setCategory(editingEvent.category);
      setTitle(editingEvent.title);
      setStartInput(toBeijingInputValue(editingEvent.startTime));
      setEndInput(toBeijingInputValue(editingEvent.endTime));
      setSourceUrl(editingEvent.sourceUrl ?? '');
      setNotes(editingEvent.notes ?? '');
      setCodesText((editingEvent.redeemCodes ?? []).join(', '));
    } else {
      const now = Date.now();
      setGameId('genshin');
      setCategory('event');
      setTitle('');
      setStartInput(toBeijingInputValue(formatBeijingIso(now)));
      setEndInput(toBeijingInputValue(formatBeijingIso(now + 7 * MS_DAY)));
      setSourceUrl('');
      setNotes('');
      setCodesText('');
    }
  }, [open, editingEvent]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const startIso = fromBeijingInputValue(startInput);
    const endIso = fromBeijingInputValue(endInput);

    const redeemCodes =
      category === 'livestream'
        ? codesText
            .split(/[,，\n\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    const res = await saveManual({
      id: editingEvent?.id,
      gameId,
      category,
      title,
      startTime: startIso,
      endTime: endIso,
      sourceUrl,
      notes,
      redeemCodes,
    });

    if (!res.ok) {
      setErrorMsg(res.message);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] md:items-center md:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={editingEvent ? '编辑手动活动' : '手动录入活动'}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="safe-pb max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-float md:max-w-lg md:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">
              {editingEvent ? '编辑手动活动' : '手动录入活动'}
            </h2>
            <p className="text-xs text-ink-muted">
              独立存于本地 IndexedDB，所有时间按北京时间（UTC+8）保存
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-secondary">
                所属游戏
              </span>
              <select
                value={gameId}
                onChange={(e) => setGameId(e.target.value as GameId)}
                className="w-full rounded-xl border border-line bg-subtle px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              >
                {GAMES_REGISTRY.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-secondary">
                事件类型
              </span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="w-full rounded-xl border border-line bg-subtle px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              >
                {CATEGORIES_REGISTRY.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-secondary">
              活动标题
            </span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：深境螺旋下半期 / 限时兑换商店"
              className="w-full rounded-xl border border-line bg-subtle px-3 py-2 text-sm text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-secondary">
                开始时间（UTC+8）
              </span>
              <input
                type="datetime-local"
                required
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                className="w-full rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink outline-none focus:border-brand"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-secondary">
                结束时间（UTC+8）
              </span>
              <input
                type="datetime-local"
                required
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                className="w-full rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink outline-none focus:border-brand"
              />
            </label>
          </div>

          {category === 'livestream' && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-secondary">
                兑换码（逗号或空格分隔）
              </span>
              <input
                type="text"
                value={codesText}
                onChange={(e) => setCodesText(e.target.value)}
                placeholder="CODE1, CODE2, CODE3"
                className="w-full rounded-xl border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
              />
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-secondary">
              官方公告链接（可选）
            </span>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-secondary">
              备注说明（可选）
            </span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：兑换码有效期至次日 23:59 / 预计维护时长 5 小时"
              className="w-full resize-none rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-muted outline-none focus:border-brand"
            />
          </label>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary hover:bg-subtle"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            {editingEvent ? '保存修改' : '添加活动'}
          </button>
        </div>
      </form>
    </div>
  );
};
