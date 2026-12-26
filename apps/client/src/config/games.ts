import type { GameId } from '@gacha-calendar/shared';

export type GameGroupId = 'mihoyo' | 'bilibili';

export interface GameMeta {
  id: GameId;
  name: string;
  shortName: string;
  group: GameGroupId;
  groupLabel: string;
  accent: string;
  accentSoft: string;
  monogram: string;
  defaultSubscribed: boolean;
}

export const GAMES_REGISTRY: readonly GameMeta[] = [
  {
    id: 'genshin',
    name: '原神',
    shortName: '原神',
    group: 'mihoyo',
    groupLabel: '米哈游全系',
    accent: '#0F766E',
    accentSoft: 'rgba(15, 118, 110, 0.14)',
    monogram: '原',
    defaultSubscribed: true,
  },
  {
    id: 'hsr',
    name: '崩坏：星穹铁道',
    shortName: '星穹铁道',
    group: 'mihoyo',
    groupLabel: '米哈游全系',
    accent: '#2563EB',
    accentSoft: 'rgba(37, 99, 235, 0.14)',
    monogram: '铁',
    defaultSubscribed: true,
  },
  {
    id: 'zzz',
    name: '绝区零',
    shortName: '绝区零',
    group: 'mihoyo',
    groupLabel: '米哈游全系',
    accent: '#D97706',
    accentSoft: 'rgba(217, 119, 6, 0.15)',
    monogram: '绝',
    defaultSubscribed: true,
  },
  {
    id: 'hi3',
    name: '崩坏3',
    shortName: '崩坏3',
    group: 'mihoyo',
    groupLabel: '米哈游全系',
    accent: '#0284C7',
    accentSoft: 'rgba(2, 132, 199, 0.14)',
    monogram: '崩3',
    defaultSubscribed: true,
  },
  {
    id: 'tot',
    name: '未定事件簿',
    shortName: '未定',
    group: 'mihoyo',
    groupLabel: '米哈游全系',
    accent: '#BE185D',
    accentSoft: 'rgba(190, 24, 93, 0.14)',
    monogram: '未',
    defaultSubscribed: true,
  },
  {
    id: 'ggz',
    name: '崩坏学园2',
    shortName: '崩坏2',
    group: 'mihoyo',
    groupLabel: '米哈游全系',
    accent: '#EA580C',
    accentSoft: 'rgba(234, 88, 12, 0.14)',
    monogram: '崩2',
    defaultSubscribed: true,
  },
  {
    id: 'fgo_cn',
    name: '命运-冠位指定',
    shortName: 'FGO 国服',
    group: 'bilibili',
    groupLabel: 'B站国服',
    accent: '#1D4ED8',
    accentSoft: 'rgba(29, 78, 216, 0.14)',
    monogram: 'FG',
    defaultSubscribed: true,
  },
  {
    id: 'azurlane_cn',
    name: '碧蓝航线',
    shortName: '碧蓝航线',
    group: 'bilibili',
    groupLabel: 'B站国服',
    accent: '#0E7490',
    accentSoft: 'rgba(14, 116, 144, 0.14)',
    monogram: '碧',
    defaultSubscribed: true,
  },
] as const;

export const ALL_GAME_IDS: readonly GameId[] = GAMES_REGISTRY.map((g) => g.id);

export const GAME_META_MAP: Record<GameId, GameMeta> = GAMES_REGISTRY.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<GameId, GameMeta>,
);

export const GAME_GROUPS: ReadonlyArray<{
  id: GameGroupId;
  label: string;
  games: readonly GameMeta[];
}> = [
  {
    id: 'mihoyo',
    label: '米哈游全系',
    games: GAMES_REGISTRY.filter((g) => g.group === 'mihoyo'),
  },
  {
    id: 'bilibili',
    label: 'B站国服',
    games: GAMES_REGISTRY.filter((g) => g.group === 'bilibili'),
  },
];
