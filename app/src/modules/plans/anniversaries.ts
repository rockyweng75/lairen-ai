import { anniversariesInRange, sortAnniversaries, type AnniversaryKind, type AnniversaryLike } from '@home/shared';
import { liveRows, type SyncState } from '../../data/sync';

/** 紀念日（#80 ③）：anniversary（全家共用，每年重複，可用農曆） */
export const anniversaries = (s: SyncState): AnniversaryLike[] => liveRows<AnniversaryLike>(s, 'anniversary').map((a) => ({ ...a, remindDays: Array.isArray(a.remindDays) ? a.remindDays : [] }));
export const anniversaryViews = (s: SyncState, today: string) => sortAnniversaries(anniversaries(s), today);
export const anniversaryDays = (s: SyncState, from: string, to: string) => anniversariesInRange(anniversaries(s), from, to);

/** 加採購的建議品項（使用者可勾選、改名，確認後才寫入） */
export const SHOPPING_IDEAS: Record<AnniversaryKind, string[]> = {
  Birthday: ['蛋糕', '禮物', '卡片', '蠟燭'],
  Wedding: ['花束', '禮物', '蛋糕'],
  Memorial: ['鮮花', '水果', '香'],
  Other: ['禮物', '卡片'],
};
