export type GameId =
  | 'genshin'
  | 'hsr'
  | 'zzz'
  | 'hi3'
  | 'tot'
  | 'ggz'
  | 'fgo_cn'
  | 'azurlane_cn';

export type EventCategory =
  | 'gacha'       // 卡池/祈愿/跃迁/调频/建造UP
  | 'event'       // 大型/限时活动
  | 'shop'        // 活动商店延期兑换截止（重点适配 FGO/碧蓝）
  | 'endgame'     // 深渊/忘却之庭/虚构/末日/式舆/危局/超弦等周期重置
  | 'maintenance' // 版本更新与例行维护
  | 'livestream'; // 前瞻直播与短时效兑换码

export interface GameEvent {
  id: string;
  gameId: GameId;
  title: string;
  category: EventCategory;
  startTime: string;      // ISO 8601 (UTC+8)
  endTime: string;        // ISO 8601 (UTC+8)
  sourceUrl?: string;
  bannerUrl?: string;
  redeemCodes?: string[]; // 仅 livestream 类型
  isCompleted?: boolean;  // 客户端本地状态，数据引擎无需填充
  isManual?: boolean;     // 客户端本地状态
  notes?: string;
}

export interface EventsPayload {
  schemaVersion: string;
  generatedAt: string;    // ISO 8601 (UTC+8)
  events: GameEvent[];
}
