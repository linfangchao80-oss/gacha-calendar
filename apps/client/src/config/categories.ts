import type { EventCategory } from '@gacha-calendar/shared';

export type ReminderAnchor = 'end' | 'start' | 'immediate';

export interface CategoryMeta {
  id: EventCategory;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  softBg: string;
  reminderAnchor: ReminderAnchor;
  defaultLeadMinutes: number;
}

export const CATEGORIES_REGISTRY: readonly CategoryMeta[] = [
  {
    id: 'gacha',
    label: '限定卡池',
    shortLabel: '卡池',
    description: '祈愿 / 跃迁 / 调频 / 建造 UP',
    color: '#D97706',
    softBg: 'rgba(217, 119, 6, 0.14)',
    reminderAnchor: 'end',
    defaultLeadMinutes: 24 * 60,
  },
  {
    id: 'event',
    label: '限时活动',
    shortLabel: '活动',
    description: '版本主题与限时玩法活动',
    color: '#0F766E',
    softBg: 'rgba(15, 118, 110, 0.14)',
    reminderAnchor: 'end',
    defaultLeadMinutes: 24 * 60,
  },
  {
    id: 'shop',
    label: '商店兑换',
    shortLabel: '商店',
    description: '活动商店延期兑换截止（独立追踪）',
    color: '#0284C7',
    softBg: 'rgba(2, 132, 199, 0.14)',
    reminderAnchor: 'end',
    defaultLeadMinutes: 24 * 60,
  },
  {
    id: 'endgame',
    label: '周期重置',
    shortLabel: '深渊/周常',
    description: '深渊 / 忘却 / 虚构 / 末日 / 式舆 / 危局 / 超弦',
    color: '#059669',
    softBg: 'rgba(5, 150, 105, 0.14)',
    reminderAnchor: 'end',
    defaultLeadMinutes: 24 * 60,
  },
  {
    id: 'maintenance',
    label: '停机维护',
    shortLabel: '维护',
    description: '版本更新与例行停服（默认对齐开始时间提醒）',
    color: '#DC2626',
    softBg: 'rgba(220, 38, 38, 0.14)',
    reminderAnchor: 'start',
    defaultLeadMinutes: 60,
  },
  {
    id: 'livestream',
    label: '前瞻兑换码',
    shortLabel: '前瞻',
    description: '前瞻特别节目与短时效兑换码',
    color: '#B45309',
    softBg: 'rgba(180, 83, 9, 0.15)',
    reminderAnchor: 'immediate',
    defaultLeadMinutes: 0,
  },
] as const;

export const ALL_CATEGORIES: readonly EventCategory[] = CATEGORIES_REGISTRY.map(
  (c) => c.id,
);

export const CATEGORY_META_MAP: Record<EventCategory, CategoryMeta> =
  CATEGORIES_REGISTRY.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<EventCategory, CategoryMeta>,
  );
