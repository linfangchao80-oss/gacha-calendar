import type { GameEvent } from '@gacha-calendar/shared';

export interface WidgetSnapshotPayload {
  updatedAt: string;
  urgentEvents: Array<{
    id: string;
    gameId: string;
    title: string;
    category: string;
    endTime: string;
  }>;
}

export async function publishWidgetSnapshot(_events: GameEvent[]): Promise<void> {
  // Phase 3/4 writes compact JSON into Capacitor Preferences (SharedPreferences)
}
