import { DISTRICTS, districtId, type District } from './districts';

/**
 * 天氣「目前位置」（#92）：純函式，App 與測試共用。
 * - 只在前景、概略精度定位；座標只存在這台裝置（存到小數 3 位，約 100 公尺，夠判斷 3 公里），不同步、不寫變更紀錄、不進日誌
 * - 在手機上找最近的鄉鎮區；送給天氣服務的是**該鄉鎮區中心點**（districts.ts 寫死的概略座標），不送裝置的座標
 * - 距上次成功定位超過 30 分鐘才重新定位；定位失敗後 5 分鐘內不重試
 * - 移動超過 3 公里才換鄉鎮區（避免在兩區交界來回切換、多打天氣 API）
 * - 定位失敗或逾時（5 秒）沿用上次位置並標示
 */
export const GPS_RELOCATE_MS = 30 * 60_000;
export const GPS_RETRY_AFTER_FAIL_MS = 5 * 60_000;
export const GPS_TIMEOUT_MS = 5_000;
export const GPS_MOVE_KM = 3;
export const GPS_LOCATION_ID = 'gps';
export const GPS_LABEL = '目前位置';

export interface GpsPoint { lat: number; lon: number }

export interface GpsState {
  /** 使用者同意使用目前位置 */
  enabled: boolean;
  /** 問過了（首次開啟生活資訊時詢問一次） */
  asked: boolean;
  /** 上次成功定位（小數 3 位） */
  fix?: GpsPoint & { at: number };
  /** 決定目前鄉鎮區時的位置（移動超過 3 公里才換） */
  anchor?: GpsPoint;
  /** 目前位置對應的鄉鎮區 id（例：臺北市大安區） */
  district?: string;
  /** 上次定位失敗的時間（沿用上次位置並標示） */
  failedAt?: number;
  /** 失敗原因：權限被拒、逾時、無法定位 */
  failure?: GpsFailure;
}
export type GpsFailure = 'denied' | 'timeout' | 'unavailable';

export const GPS_INITIAL: GpsState = { enabled: false, asked: false };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
/** 座標四捨五入（存裝置用 3 位；顯示或比較用） */
export const roundPoint = (p: GpsPoint, digits = 3): GpsPoint => ({ lat: round(p.lat, digits), lon: round(p.lon, digits) });

/** 兩點距離（公里，haversine） */
export function distanceKm(a: GpsPoint, b: GpsPoint): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 最近的鄉鎮區（在手機上計算） */
export function nearestDistrict(p: GpsPoint, list: readonly District[] = DISTRICTS): District {
  let best = list[0];
  let bestD = Infinity;
  for (const d of list) {
    const km = distanceKm(p, d);
    if (km < bestD) { best = d; bestD = km; }
  }
  return best;
}

/** 現在要不要重新定位 */
export function shouldLocate(s: GpsState, now: number): boolean {
  if (!s.enabled) return false;
  if (s.failedAt && now - s.failedAt < GPS_RETRY_AFTER_FAIL_MS && (!s.fix || s.failedAt > s.fix.at)) return false;
  return !s.fix || now - s.fix.at > GPS_RELOCATE_MS;
}

/** 定位成功：移動超過 3 公里（或第一次）才換鄉鎮區 */
export function applyFix(s: GpsState, raw: GpsPoint, now: number): GpsState {
  const p = roundPoint(raw);
  const fix = { ...p, at: now };
  const { failedAt: _f, failure: _r, ...rest } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
  if (s.anchor && s.district && distanceKm(s.anchor, p) <= GPS_MOVE_KM) return { ...rest, fix };
  return { ...rest, fix, anchor: p, district: districtId(nearestDistrict(p)) };
}

/** 定位失敗：沿用上次位置並標示 */
export const applyFailure = (s: GpsState, failure: GpsFailure, now: number): GpsState => ({ ...s, failedAt: now, failure });

/** 關閉「目前位置」：刪除已存座標與鄉鎮區（保留問過的紀錄） */
export const disableGps = (): GpsState => ({ enabled: false, asked: true });

export function normalizeGps(raw: unknown): GpsState {
  const r = (raw ?? {}) as Partial<GpsState>;
  const pt = (x: unknown): x is GpsPoint => !!x && typeof (x as GpsPoint).lat === 'number' && typeof (x as GpsPoint).lon === 'number';
  if (!r.enabled) return { enabled: false, asked: r.asked === true };
  return {
    enabled: true, asked: true,
    ...(pt(r.fix) && typeof r.fix.at === 'number' ? { fix: { ...roundPoint(r.fix), at: r.fix.at } } : {}),
    ...(pt(r.anchor) ? { anchor: roundPoint(r.anchor) } : {}),
    ...(typeof r.district === 'string' ? { district: r.district } : {}),
    ...(typeof r.failedAt === 'number' ? { failedAt: r.failedAt } : {}),
    ...(r.failure === 'denied' || r.failure === 'timeout' || r.failure === 'unavailable' ? { failure: r.failure } : {}),
  };
}

/** 「目前位置」地點（排第一個）；沒有鄉鎮區時不加 */
export function gpsLocation(s: GpsState): { id: string; label: string; district: string } | null {
  return s.enabled && s.district ? { id: GPS_LOCATION_ID, label: GPS_LABEL, district: s.district } : null;
}

/** 把目前位置放在地點清單第一個；同一鄉鎮區的手動地點仍保留（各自有名稱） */
export function withGpsLocation<L extends { id: string; label: string; district: string }>(locations: L[], s: GpsState): Array<L | { id: string; label: string; district: string }> {
  const rest = locations.filter((l) => l.id !== GPS_LOCATION_ID);
  const g = gpsLocation(s);
  return g ? [g, ...rest] : rest;
}

/** 存回設定前拿掉目前位置（它只存在 life.gps） */
export const withoutGpsLocation = <L extends { id: string }>(locations: L[]): L[] => locations.filter((l) => l.id !== GPS_LOCATION_ID);

/** 失敗標示文字 */
export function gpsStatusText(s: GpsState): string | null {
  if (!s.enabled || !s.failedAt || (s.fix && s.fix.at > s.failedAt)) return null;
  const why = s.failure === 'denied' ? '沒有位置權限' : s.failure === 'timeout' ? '定位逾時' : '無法定位';
  return s.district ? `${why}，沿用上次位置` : `${why}，請手動選擇地點`;
}
