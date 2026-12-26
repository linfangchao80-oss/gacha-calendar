import type { EventsPayload } from '@gacha-calendar/shared';
import { formatBeijingIso, MS_DAY, MS_HOUR } from './time';

/**
 * Generates realistic UTC+8 sample events anchored to the current clock so Phase 2 UI
 * and docs/REVIEW.md edge cases can be verified before data-engine emits events.json.
 * Only dynamically imported behind `if (import.meta.env.DEV)`.
 */
export function buildDevSamplePayload(nowMs: number = Date.now()): EventsPayload {
  const at = (deltaMs: number) => formatBeijingIso(nowMs + deltaMs);

  return {
    schemaVersion: '1.0.0',
    generatedAt: at(0),
    events: [
      {
        id: 'genshin:endgame:abyss-2026-12b',
        gameId: 'genshin',
        title: '深境螺旋 · 12月下半期重置',
        category: 'endgame',
        startTime: at(-14 * MS_DAY),
        endTime: at(11 * MS_HOUR),
        sourceUrl: 'https://ys.mihoyo.com/',
        notes: '满星原石奖励截止前请务必清完 9~12 层。',
      },
      {
        id: 'genshin:gacha:v62-p1-char',
        gameId: 'genshin',
        title: '限定角色祈愿「霜星巡礼」UP',
        category: 'gacha',
        startTime: at(-6 * MS_DAY),
        endTime: at(15 * MS_DAY),
        sourceUrl: 'https://ys.mihoyo.com/',
      },
      {
        id: 'genshin:event:winter-festival',
        gameId: 'genshin',
        title: '大型版本活动「雪原星灯祭」',
        category: 'event',
        startTime: at(-3 * MS_DAY),
        endTime: at(12 * MS_DAY),
        sourceUrl: 'https://ys.mihoyo.com/',
        notes: '含限定四星武器与智识之冕奖励。',
      },
      {
        id: 'hsr:livestream:v40-preview',
        gameId: 'hsr',
        title: '《崩坏：星穹铁道》版本前瞻特别节目',
        category: 'livestream',
        startTime: at(-5 * MS_HOUR),
        endTime: at(-3 * MS_HOUR),
        redeemCodes: ['STARRAIL300A', 'POMPOM2026B', 'ASTRALEXPRESSC'],
        sourceUrl: 'https://sr.mihoyo.com/',
        notes: '兑换码有效期至次日 23:59（UTC+8），请尽快在游戏内或网页兑换。',
      },
      {
        id: 'hsr:gacha:v38-p2-warp',
        gameId: 'hsr',
        title: '角色活动跃迁「星海归途」下半池',
        category: 'gacha',
        startTime: at(-18 * MS_DAY),
        endTime: at(42 * MS_HOUR),
        sourceUrl: 'https://sr.mihoyo.com/',
      },
      {
        id: 'hsr:endgame:moc-2026-12',
        gameId: 'hsr',
        title: '混沌回忆 · 末日幻影本期结算',
        category: 'endgame',
        startTime: at(-10 * MS_DAY),
        endTime: at(18 * MS_DAY),
      },
      {
        id: 'zzz:maintenance:v25-update',
        gameId: 'zzz',
        title: '版本更新停服维护公告',
        category: 'maintenance',
        startTime: at(18 * MS_HOUR),
        endTime: at(23 * MS_HOUR),
        sourceUrl: 'https://zzz.mihoyo.com/',
        notes: '预计维护时长 5 小时（预计 11:00 开服，以官方实际开服为准），停服前请清完电量。',
      },
      {
        id: 'zzz:endgame:shiyu-2026-12b',
        gameId: 'zzz',
        title: '式舆防卫战 · 剧变节点重置',
        category: 'endgame',
        startTime: at(-12 * MS_DAY),
        endTime: at(52 * MS_HOUR),
      },
      {
        id: 'zzz:event:hollow-zero-bounty',
        gameId: 'zzz',
        title: '限时玩法「空洞协奏悬赏」',
        category: 'event',
        startTime: at(2 * MS_DAY),
        endTime: at(16 * MS_DAY),
      },
      {
        id: 'fgo_cn:event:christmas-box-2026',
        gameId: 'fgo_cn',
        title: '限时无限池活动「圣夜星光巡演」本体',
        category: 'event',
        startTime: at(-11 * MS_DAY),
        endTime: at(8 * MS_HOUR),
        sourceUrl: 'https://game.bilibili.com/fgo/',
        notes: '活动副本将在 14:00 准时关闭，刷池请提前规划苹果。',
      },
      {
        id: 'fgo_cn:shop:christmas-box-2026-shop',
        gameId: 'fgo_cn',
        title: '「圣夜星光巡演」活动商店 & 奖池兑换',
        category: 'shop',
        startTime: at(-11 * MS_DAY),
        endTime: at(7 * MS_DAY + 8 * MS_HOUR),
        sourceUrl: 'https://game.bilibili.com/fgo/',
        notes: '独立商店周期：活动本体打卡或过期后仍保留兑换窗口 7 天。',
      },
      {
        id: 'azurlane_cn:event:northern-overture-rerun',
        gameId: 'azurlane_cn',
        title: '大型海域活动「极北序曲」作战期',
        category: 'event',
        startTime: at(-9 * MS_DAY),
        endTime: at(3 * MS_DAY),
        sourceUrl: 'https://game.bilibili.com/blhx/',
      },
      {
        id: 'azurlane_cn:shop:northern-overture-shop',
        gameId: 'azurlane_cn',
        title: '「极北序曲」PT 补给商店延期兑换',
        category: 'shop',
        startTime: at(-9 * MS_DAY),
        endTime: at(10 * MS_DAY),
        sourceUrl: 'https://game.bilibili.com/blhx/',
        notes: '作战结束后商店延期开放 7 天，别忘兑换彩装与心智单元。',
      },
      {
        id: 'azurlane_cn:gacha:ur-build-up',
        gameId: 'azurlane_cn',
        title: '限时建造 · UR 舰船概率 UP',
        category: 'gacha',
        startTime: at(-9 * MS_DAY),
        endTime: at(3 * MS_DAY),
      },
      {
        id: 'hi3:endgame:superstring-2026-w52',
        gameId: 'hi3',
        title: '超弦空间 · 本期结算截止',
        category: 'endgame',
        startTime: at(-2 * MS_DAY),
        endTime: at(19 * MS_HOUR),
      },
      {
        id: 'hi3:event:elysian-winter',
        gameId: 'hi3',
        title: '版本主题活动「星海往事」',
        category: 'event',
        startTime: at(-4 * MS_DAY),
        endTime: at(19 * MS_DAY),
      },
      {
        id: 'tot:gacha:shadow-of-themis-winter',
        gameId: 'tot',
        title: '女神之影「冬日恋曲」SSR 概率提升',
        category: 'gacha',
        startTime: at(-2 * MS_DAY),
        endTime: at(9 * MS_DAY),
      },
      {
        id: 'ggz:event:boss-rush-2026',
        gameId: 'ggz',
        title: '限时活动「幻海秘境竞速」',
        category: 'event',
        startTime: at(1 * MS_DAY),
        endTime: at(11 * MS_DAY),
      },
    ],
  };
}

export const DEV_FAULT_INJECTION_SAMPLES = {
  htmlErrorPage: '<!doctype html><html><body><h1>502 Bad Gateway</h1></body></html>',
  incompatibleMajor: JSON.stringify({
    schemaVersion: '2.0.0',
    generatedAt: formatBeijingIso(Date.now() + 3600_000),
    events: [],
  }),
  olderSnapshot: JSON.stringify({
    schemaVersion: '1.0.0',
    generatedAt: '2025-01-01T00:00:00+08:00',
    events: [],
  }),
};
