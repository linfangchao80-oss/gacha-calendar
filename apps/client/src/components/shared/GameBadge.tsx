import React, { useState } from 'react';
import type { GameId } from '@gacha-calendar/shared';
import { GAME_META_MAP } from '@/config/games';

export const GameAvatar: React.FC<{
  gameId: GameId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}> = ({ gameId, size = 'sm' }) => {
  const meta = GAME_META_MAP[gameId];
  const dims =
    size === 'xs'
      ? 'h-5 w-5 text-[10px] rounded'
      : size === 'sm'
        ? 'h-6 w-6 text-[11px] rounded-md'
        : size === 'md'
          ? 'h-8 w-8 text-xs rounded-lg'
          : 'h-10 w-10 text-sm rounded-xl';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-semibold text-white select-none ${dims}`}
      style={{ backgroundColor: meta.accent }}
      aria-hidden="true"
    >
      {meta.monogram}
    </span>
  );
};

/**
 * Displays remote bannerUrl when available, gracefully falling back to a local
 * zero-network monogram card on hotlink blocking, timeout, or offline (REVIEW.md §3).
 */
export const EventBannerFallback: React.FC<{
  gameId: GameId;
  title: string;
  bannerUrl?: string;
}> = ({ gameId, title, bannerUrl }) => {
  const [failed, setFailed] = useState(false);
  const meta = GAME_META_MAP[gameId];

  if (bannerUrl && !failed) {
    return (
      <div className="relative h-32 w-full overflow-hidden rounded-xl bg-subtle">
        <img
          src={bannerUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className="relative flex h-24 w-full items-center gap-3.5 overflow-hidden rounded-xl border border-line px-4"
      style={{
        background: `linear-gradient(125deg, ${meta.accentSoft} 0%, var(--bg-subtle) 100%)`,
      }}
    >
      <GameAvatar gameId={gameId} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-ink-muted">{meta.groupLabel}</div>
        <div className="truncate text-base font-semibold text-ink">{meta.name}</div>
      </div>
    </div>
  );
};
