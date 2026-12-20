import { dayInfo, mealStatsEnabled, mealSummary, normalizeMealSettings, type Meal, type MealCheckLike, type MealHabitLike, type MealRoundLike, type MealSettings, type MealSummary, type RoundReplyLike } from '@home/shared';
import { billCalendar } from '../ledger/bills';
import { getRow, liveRows, type SyncState } from '../../data/sync';

/**
 * 用餐確認（#80 ①）：回覆 mealCheck（id＝日期:餐:成員，每人一筆、只改自己的）、
 * 習慣 mealHabit（id＝成員）、家庭設定 mealSettings（id＝household）。
 */
export const MEAL_SETTINGS_ID = 'household';

export const mealSettingsOf = (s: SyncState): MealSettings => normalizeMealSettings(getRow<Partial<MealSettings>>(s, 'mealSettings', MEAL_SETTINGS_ID));
export const mealChecks = (s: SyncState): MealCheckLike[] => liveRows<MealCheckLike>(s, 'mealCheck');
export const mealHabits = (s: SyncState): MealHabitLike[] => liveRows<MealHabitLike & { id: string }>(s, 'mealHabit').map((h) => ({ memberId: h.memberId ?? h.id, rules: Array.isArray(h.rules) ? h.rules : [] }));
export const memberIds = (s: SyncState): string[] => liveRows<{ id: string }>(s, 'member').map((m) => m.id);
export const memberNames = (s: SyncState) => new Map(liveRows<{ id: string; displayName: string }>(s, 'member').map((m) => [m.id, m.displayName]));

/** 用餐統計是否開啟（沒設定時：家裡只有自己一人就不開） */
export const mealStatsOn = (s: SyncState) => mealStatsEnabled(mealSettingsOf(s), memberIds(s).length);

export function mealView(s: SyncState, date: string, meal: Meal): MealSummary {
  return mealSummary(date, meal, memberIds(s), mealChecks(s), mealHabits(s), mealSettingsOf(s));
}

/** 晚餐轉盤（#65）連動：當晚預計用餐人數（#65 尚未實作，先提供給之後接） */
export const portionsFor = (s: SyncState, date: string, meal: Meal = 'Dinner') => mealView(s, date, meal).portions;

/** 這天是不是假日（週末、國定假日、彈性放假；補班日算平日）：有辦公日曆快取時依日曆，沒有時只看週末 */
export const mealDayOff = (date: string) => dayInfo(date, billCalendar()).off;

/** 臨時統計（飲料、宵夜）：mealRound＋每人一筆 mealRoundReply */
export const mealRounds = (s: SyncState): MealRoundLike[] => liveRows<MealRoundLike>(s, 'mealRound');
export const roundReplies = (s: SyncState): RoundReplyLike[] => liveRows<RoundReplyLike>(s, 'mealRoundReply');
