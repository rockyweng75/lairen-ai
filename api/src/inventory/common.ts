import { conflict } from '../common/problem';

export const RESTORE_WINDOW_MS = 10 * 60 * 1000;

export function withinRestoreWindow(updatedAt: Date, now = Date.now()) {
  return now - updatedAt.getTime() <= RESTORE_WINDOW_MS;
}

/** 用戶端產生 id 的冪等建立：同家庭已存在 → 視為重送；其他家庭 → 衝突 */
export function assertSameHousehold(existing: { householdId: string } | undefined, householdId: string) {
  if (existing && existing.householdId !== householdId) throw conflict('資料 id 衝突');
  return !!existing;
}
