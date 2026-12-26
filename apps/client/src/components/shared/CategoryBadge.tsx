import React from 'react';
import type { EventCategory } from '@gacha-calendar/shared';
import {
  Calendar,
  Radio,
  ShoppingBag,
  Sparkles,
  Swords,
  Wrench,
} from 'lucide-react';
import { CATEGORY_META_MAP } from '@/config/categories';

export const CategoryIcon: React.FC<{
  category: EventCategory;
  className?: string;
}> = ({ category, className = 'h-3.5 w-3.5' }) => {
  switch (category) {
    case 'gacha':
      return <Sparkles className={className} />;
    case 'event':
      return <Calendar className={className} />;
    case 'shop':
      return <ShoppingBag className={className} />;
    case 'endgame':
      return <Swords className={className} />;
    case 'maintenance':
      return <Wrench className={className} />;
    case 'livestream':
      return <Radio className={className} />;
  }
};

export const CategoryBadge: React.FC<{
  category: EventCategory;
  compact?: boolean;
}> = ({ category, compact = false }) => {
  const meta = CATEGORY_META_MAP[category];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md font-medium whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      }`}
      style={{
        backgroundColor: meta.softBg,
        color: meta.color,
      }}
    >
      <CategoryIcon category={category} className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
};
