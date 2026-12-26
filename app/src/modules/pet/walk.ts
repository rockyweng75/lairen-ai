import { petWalkAutoEnd, petWalkResult, petWalkSample, petWalkStart, type PetStepReading, type PetWalkHealth, type PetWalkResult, type PetWalkSession } from '@home/shared';
import { Platform } from 'react-native';
import { walkSensorNative, type HealthStatus } from '../../../modules/expo-walk-sensor/src';
import { persist } from '../../data/persist';

/**
 * issue 284 背景散步：散步狀態只存在裝置（pet.walk），寵物頁開始、回家結束。
 * 手機內建計步器開始／結束各讀一次相減；有 Health Connect 授權時讀這段時間的步數、距離（比較準）。
 * App 不在前景時不執行任何程式：打開 App、回到寵物頁時才讀一次計步器，判斷要不要自動結束。
 */
const KEY = 'pet.walk';

/** 這台裝置能不能背景散步（要 Android 手機、新版 APK 有原生模組、有內建計步器） */
export const bgWalkSupported = (): boolean => Platform.OS === 'android' && !!walkSensorNative && safe(() => walkSensorNative!.hasStepCounter(), false);

function safe<T>(f: () => T, fallback: T): T {
  try { return f(); } catch { return fallback; }
}

const listeners = new Set<(s: PetWalkSession | null) => void>();
/** 散步狀態改變（寵物頁、帶寵物出門同步顯示） */
export const onWalk = (cb: (s: PetWalkSession | null) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export const loadWalk = async (): Promise<PetWalkSession | null> => (await persist.read<PetWalkSession>(KEY).catch(() => null)) ?? null;
export async function saveWalk(s: PetWalkSession | null) {
  await persist.write(KEY, s).catch(() => {});
  listeners.forEach((cb) => cb(s));
}

export const readSteps = async (): Promise<PetStepReading | null> => (walkSensorNative ? walkSensorNative.readStepCounter().catch(() => null) : null);

/** 「體能活動」權限（expo-sensors 的計步權限就是這個） */
export async function askActivityPermission(): Promise<boolean> {
  try {
    const { Pedometer } = await import('expo-sensors');
    const cur = await Pedometer.getPermissionsAsync();
    if (cur.granted) return true;
    return (await Pedometer.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export const healthStatus = (): HealthStatus => (walkSensorNative ? safe(() => walkSensorNative!.healthStatus(), 'unavailable') : 'unavailable');
export const healthGranted = async (): Promise<boolean> => (walkSensorNative ? walkSensorNative.healthGranted().catch(() => false) : false);
export const requestHealth = async (): Promise<boolean> => (walkSensorNative ? walkSensorNative.requestHealth().catch(() => false) : false);
async function healthRead(start: number, end: number) {
  if (!walkSensorNative) return null;
  return walkSensorNative.healthRead(start, end).catch(() => null);
}

/** 開始散步：讀一次計步器當起點 */
export async function beginWalk(now = Date.now()): Promise<PetWalkSession> {
  const s = petWalkStart(now, await readSteps());
  await saveWalk(s);
  return s;
}

/** 讀一次計步器並存起來；回傳更新後的狀態與該不該自動結束（結束時間） */
export async function checkWalk(s: PetWalkSession, now = Date.now()): Promise<{ s: PetWalkSession; autoEnd: number | null }> {
  const next = petWalkSample(s, await readSteps(), now);
  await saveWalk(next);
  const hc = now - next.start >= 60 * 60_000 ? await healthRead(next.start, now) : null;
  return { s: next, autoEnd: petWalkAutoEnd(next, now, hc?.lastStepAt ?? null) };
}

/** 結束：算出這趟的步數、距離、分鐘（不寫入；呼叫端記錄後再清掉狀態） */
export async function endWalk(s: PetWalkSession, end = Date.now()): Promise<PetWalkResult> {
  const last = petWalkSample(s, end >= Date.now() - 60_000 ? await readSteps() : null, end);
  const hc = await healthRead(last.start, end);
  const h: PetWalkHealth | null = hc ? { steps: hc.steps, meters: hc.meters } : null;
  return petWalkResult(last, end, h);
}

/** 散步途中在帶寵物出門撿了一次球（日記卡用） */
export async function addWalkBall() {
  const s = await loadWalk();
  if (s) await saveWalk({ ...s, balls: s.balls + 1 });
}
