import { applyFailure, applyFix, disableGps, GPS_INITIAL, GPS_TIMEOUT_MS, normalizeGps, shouldLocate, type GpsFailure, type GpsPoint, type GpsState } from '@home/shared';
import { diag } from './diagLog';
import { persist } from './persist';

/**
 * 天氣「目前位置」（#92）：只在前景、概略精度定位（expo-location Accuracy.Low；Android 只有 ACCESS_COARSE_LOCATION）。
 * 狀態存在這台裝置的 `life.gps`（一般快取，依安全等級加密；不同步、不寫變更紀錄）。
 * 診斷日誌只記「定位成功／失敗」，不記座標或鄉鎮區。規則（30 分鐘、3 公里、失敗沿用）在 @home/shared life/gps。
 */
export const GPS_KEY = 'life.gps';

export type Permission = 'granted' | 'denied' | 'undetermined';
export interface Locator {
  /** 目前的權限（不跳視窗） */
  permission(): Promise<Permission>;
  /** 要求前景位置權限（跳系統視窗） */
  request(): Promise<Permission>;
  /** 取得概略位置 */
  current(): Promise<GpsPoint>;
}

/** expo-location（網頁版用瀏覽器 geolocation，enableHighAccuracy: false） */
export const expoLocator: Locator = {
  async permission() {
    const L = await import('expo-location');
    const r = await L.getForegroundPermissionsAsync();
    return r.granted ? 'granted' : r.canAskAgain ? 'undetermined' : 'denied';
  },
  async request() {
    const L = await import('expo-location');
    const r = await L.requestForegroundPermissionsAsync();
    return r.granted ? 'granted' : 'denied';
  },
  async current() {
    const L = await import('expo-location');
    const p = await L.getCurrentPositionAsync({ accuracy: L.Accuracy.Low, mayShowUserSettingsDialog: false });
    return { lat: p.coords.latitude, lon: p.coords.longitude };
  },
};

let locator: Locator = expoLocator;
/** 測試用 */
export const setLocator = (l: Locator) => { locator = l; };

export const loadGps = async (): Promise<GpsState> => normalizeGps(await persist.read<unknown>(GPS_KEY).catch(() => null));
export const saveGps = (s: GpsState) => persist.write(GPS_KEY, s);

class Timeout extends Error {}
class Denied extends Error {}
const withTimeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Timeout()), ms))]);

export interface GpsUpdate { state: GpsState; changed: boolean; located: boolean }
let running: Promise<GpsUpdate> | null = null;

/**
 * 需要時重新定位（距上次成功超過 30 分鐘；失敗後 5 分鐘內不重試）。不會跳權限視窗：沒有權限就記為失敗、沿用上次位置。
 * changed＝目前位置的鄉鎮區變了（要重查天氣）。
 */
export function updateGps(now = Date.now(), force = false): Promise<GpsUpdate> {
  return (running ??= (async () => {
    try {
      const s = await loadGps();
      if (!s.enabled || (!force && !shouldLocate(s, now))) return { state: s, changed: false, located: false };
      let next: GpsState;
      try {
        if ((await locator.permission()) !== 'granted') throw new Denied();
        next = applyFix(s, await withTimeout(locator.current(), GPS_TIMEOUT_MS), now);
        diag('app', 'info', '定位成功');
      } catch (e) {
        const why: GpsFailure = e instanceof Denied ? 'denied' : e instanceof Timeout ? 'timeout' : 'unavailable';
        next = applyFailure(s, why, now);
        diag('app', 'warn', '定位失敗');
      }
      // 定位期間被關掉：不寫回
      const latest = await loadGps();
      if (!latest.enabled) return { state: latest, changed: false, located: false };
      await saveGps(next);
      return { state: next, changed: next.district !== s.district, located: true };
    } finally {
      running = null;
    }
  })());
}
/** 使用者同意使用目前位置：要求權限 → 立刻定位一次；拒絕就維持手動地點 */
export async function enableGps(now = Date.now()): Promise<{ ok: boolean; state: GpsState }> {
  const granted = (await locator.permission().catch(() => 'denied' as Permission)) === 'granted' || (await locator.request().catch(() => 'denied' as Permission)) === 'granted';
  if (!granted) {
    const off = { ...GPS_INITIAL, asked: true };
    await saveGps(off);
    diag('app', 'warn', '定位失敗');
    return { ok: false, state: off };
  }
  await saveGps({ ...(await loadGps()), enabled: true, asked: true });
  const r = await updateGps(now, true);
  return { ok: true, state: r.state };
}

/** 不使用（首次詢問時拒絕）：記下問過了 */
export const declineGps = () => saveGps({ ...GPS_INITIAL, asked: true });

/**
 * 關閉目前位置：刪除已存座標與鄉鎮區；那個鄉鎮區的天氣／空品快取若不是手動地點在用，也一起刪（不留下去過哪裡）
 * manualDistricts：手動地點的鄉鎮區
 */
export async function turnOffGps(manualDistricts: string[] = []): Promise<void> {
  const prev = await loadGps();
  await saveGps(disableGps());
  if (prev.district && !manualDistricts.includes(prev.district)) {
    for (const k of [`life.cache.weather.${prev.district}`, `life.cache.air.${prev.district}`]) await persist.write(k, null).catch(() => 0);
  }
}
