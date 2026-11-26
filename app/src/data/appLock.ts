import { Platform } from 'react-native';
import type { AppLockSettings, LockTimeout } from './vaultCore';

/**
 * App 鎖（#57）的判斷：純函式，畫面與測試共用。
 * - mode app：開 App 時要解鎖；sensitive：只在看個人帳、金鑰、邀請碼時
 * - 背景超過 timeoutMin 分鐘回前景要重新解鎖；沒超過就沿用
 */
export interface LockState {
  /** 上次解鎖時間；null＝還沒解鎖（或已重新上鎖） */
  unlockedAt: number | null;
  /** 進背景的時間；null＝在前景 */
  backgroundAt: number | null;
}

export const LOCKED: LockState = { unlockedAt: null, backgroundAt: null };

/** 背景時間有沒有超過逾時；0＝直到離開 App（只要進過背景就算超過，#94） */
export const timedOut = (timeoutMin: LockTimeout, backgroundAt: number, now: number) => (timeoutMin === 0 ? true : now - backgroundAt > timeoutMin * 60_000);

/** 這個範圍現在要不要先解鎖 */
export function needsUnlock(lock: AppLockSettings | null, s: LockState, now: number, scope: 'app' | 'sensitive'): boolean {
  if (!lock) return false;
  if (scope === 'app' && lock.mode !== 'app') return false;
  if (s.unlockedAt === null) return true;
  return s.backgroundAt !== null && timedOut(lock.timeoutMin, s.backgroundAt, now);
}

/** 進背景：記下時間 */
export const onBackground = (s: LockState, now: number): LockState => (s.backgroundAt === null ? { ...s, backgroundAt: now } : s);

/** 回前景：背景超過逾時就重新上鎖，否則沿用 */
export function onForeground(lock: AppLockSettings | null, s: LockState, now: number): LockState {
  if (!lock || s.backgroundAt === null) return { ...s, backgroundAt: null };
  if (timedOut(lock.timeoutMin, s.backgroundAt, now)) return LOCKED;
  return { ...s, backgroundAt: null };
}

export const TIMEOUT_OPTIONS: LockTimeout[] = [1, 5, 15, 0];
export const timeoutLabel = (m: LockTimeout) => (m === 0 ? '直到離開 App' : `${m} 分鐘`);

export type AuthResult = { ok: true } | { ok: false; reason: string };

/** 這台能不能用 App 鎖：手機有生物辨識或裝置 PIN；網頁版不支援 */
export async function lockAvailable(): Promise<{ ok: boolean; reason?: string }> {
  if (Platform.OS === 'web') return { ok: false, reason: '網頁版不支援 App 鎖' };
  try {
    const LA = await import('expo-local-authentication');
    if (!(await LA.hasHardwareAsync())) return { ok: false, reason: '這支手機沒有生物辨識硬體' };
    const level = await LA.getEnrolledLevelAsync();
    if (level === LA.SecurityLevel.NONE) return { ok: false, reason: '請先在手機設定螢幕鎖（指紋、臉部或 PIN）' };
    return { ok: true };
  } catch {
    return { ok: false, reason: '無法使用生物辨識' };
  }
}

/** 跳出指紋／臉部／裝置 PIN 驗證 */
export async function authenticate(prompt = '解鎖來人 AI'): Promise<AuthResult> {
  if (Platform.OS === 'web') return { ok: true };
  try {
    const LA = await import('expo-local-authentication');
    const r = await LA.authenticateAsync({ promptMessage: prompt, cancelLabel: '取消', disableDeviceFallback: false });
    if (r.success) return { ok: true };
    return { ok: false, reason: r.error === 'user_cancel' || r.error === 'system_cancel' || r.error === 'app_cancel' ? '已取消' : r.error === 'lockout' ? '嘗試太多次，請稍後再試' : r.error === 'not_enrolled' ? '請先在手機設定螢幕鎖' : '驗證沒有通過' };
  } catch {
    return { ok: false, reason: '無法使用生物辨識' };
  }
}
