import type { LifeCardPref } from './layout';
import { fetchAirQuality } from './airQuality';
import { refreshCalendar } from './calendar';
import { findDistrict } from './districts';
import { refreshDraws } from './lottery';
import { fetchSuspension } from './suspension';
import { fetchCwaAlerts } from './cwa';
import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { refreshOil, type FuelKey } from './oil';
import { LIFE_TTL } from './sources';
import { fetchBusEta, fetchRail, type BusEta, type RailKind, type TdxAccessArg, type TdxKeys } from './tdx';
import type { AccessMode, PaidPlatform } from './entitlement';
import { meteoGet, type MeteoAccessArg } from './openMeteo';
import { taipeiDate } from './time';
import { forecastUrl, parseForecast, type Forecast } from './weather';

/**
 * 生活資訊設定（只存在裝置 life.settings；預設不分享給家人）。
 * 地點只到鄉鎮區；站牌與路線只存代碼。
 */
export interface LifeLocation { id: string; label: string; district: string }
export interface LifeRail { id: string; kind: RailKind; from: string; to: string }
export interface LifeBus { id: string; city: string; stationId: string; name: string }
export interface LifeSettings {
  locations: LifeLocation[]; rails: LifeRail[]; buses: LifeBus[]; fuel: FuelKey | null;
  /** 降雨、大雨強風推播（只在這台裝置；預設開） */
  push?: boolean;
  /** 付費平台的使用方式：自己的金鑰（免費，預設）或訂閱線上平台（見 entitlement.ts） */
  accessModes?: Partial<Record<PaidPlatform, AccessMode>>;
  /** 今天頁的卡片順序與開關（見 layout.ts lifeCards；沒設定用預設） */
  cards?: LifeCardPref[];
  /** 「和你家有關」關掉的提醒分組（LIFE_TIP_GROUPS 的 id） */
  hiddenTips?: string[];
  /** @deprecated 舊版 TDX 模式（'provider'＝訂閱）；改用 accessModes，讀取用 accessModeOf */
  tdxMode?: string;
}
/** 選用金鑰（加密存在裝置 life.keys，不寫進變更紀錄、不同步） */
export interface LifeKeys { tdx?: TdxKeys | null; cwa?: string | null; /** Open-Meteo 商用金鑰 */ openMeteo?: string | null }

export const DEFAULT_LIFE_SETTINGS: LifeSettings = { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [], buses: [], fuel: '95', push: true };

export const weatherKey = (loc: LifeLocation) => `weather.${loc.district}`;

export function fetchWeather(f: LifeFetcher, loc: LifeLocation, mode: LifeMode = 'auto', access?: MeteoAccessArg): Promise<LifeResult<Forecast>> | null {
  const d = findDistrict(loc.district);
  if (!d) return null;
  return meteoGet(f, access, { key: weatherKey(loc), source: 'weather', url: forecastUrl(d.lat, d.lon), ttl: LIFE_TTL.weather, mode, parse: parseForecast });
}

/**
 * 開 App（或下拉更新）時要做的查詢：各地點天氣（每地點每小時最多 1 次）、常用路線當日時刻（一天一次）、
 * 油價（依週日時程）、有授權碼時的氣象署特報；#49 空品、發票、日曆、回收、停班課。公車到站不在這裡（只在車班頁開著時輪詢）。
 * 同縣市多個地點各自查（Open-Meteo 以座標查詢，沒有縣市合併端點）；同一鄉鎮區只查一次。
 */
export interface RefreshAccess {
  /** 台鐵／高鐵時刻表（沒指定時用 keys.tdx） */
  rail?: TdxAccessArg;
  /** 天氣預報（沒指定時用免費方案） */
  weather?: MeteoAccessArg;
  /** 空氣品質（沒指定時用免費方案） */
  air?: MeteoAccessArg;
}

export async function refreshLife(f: LifeFetcher, s: LifeSettings, keys: LifeKeys, nowMs: number, mode: LifeMode = 'auto', access: RefreshAccess = {}) {
  const rail = 'rail' in access ? access.rail : keys.tdx;
  const today = taipeiDate(nowMs);
  const seen = new Set<string>();
  const jobs: Array<Promise<unknown>> = [];
  for (const loc of s.locations) {
    if (seen.has(loc.district)) continue;
    seen.add(loc.district);
    const p = fetchWeather(f, loc, mode, access.weather);
    if (p) jobs.push(p);
    // #49 空品與天氣同一次排程
    const a = fetchAirQuality(f, loc.district, mode, access.air);
    if (a) jobs.push(a);
  }
  for (const r of s.rails) jobs.push(fetchRail(f, r.kind, r.from, r.to, today, mode, rail, nowMs));
  jobs.push(refreshOil(f, nowMs));
  if (keys.cwa) jobs.push(fetchCwaAlerts(f, keys.cwa, mode));
  // #49 發票中獎號碼（開獎時程）、辦公日曆（一年一次）、停班停課（有公告 30 分鐘／沒公告 6 小時，只在開 App 時）
  // 食品回收暫停：食藥署資料集 62 的 json 匯出實際是 12 MB 以上的 ZIP（2026-11-20 實測），無法解析且太耗流量
  jobs.push(refreshDraws(f, nowMs), refreshCalendar(f, nowMs), fetchSuspension(f, mode));
  await Promise.all(jobs);
}

/** 車班頁開著且前景時，每 30 秒呼叫一次；沒有金鑰也沒有訂閱時不查 */
export async function pollBuses(f: LifeFetcher, s: LifeSettings, keys: LifeKeys, nowMs: number, mode: LifeMode = 'auto', busAccess?: TdxAccessArg): Promise<Record<string, LifeResult<BusEta[]>>> {
  const out: Record<string, LifeResult<BusEta[]>> = {};
  const access = busAccess !== undefined ? busAccess : keys.tdx;
  if (!access || 'blocked' in access) return out;
  for (const b of s.buses) out[b.id] = await fetchBusEta(f, access, b.city, b.stationId, nowMs, mode);
  return out;
}
