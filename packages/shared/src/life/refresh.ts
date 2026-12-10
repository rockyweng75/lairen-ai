import { categoryOn, lifeCategories, type LifeCategoryId, type LifeCategoryPref } from './categories';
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
  /** #64 分類開關與順序（見 categories.ts lifeCategories；關閉的不發請求） */
  categories?: LifeCategoryPref[];
  /** #64 農民曆顯示宜忌（預設開） */
  yiJi?: boolean;
  /** @deprecated 舊版 TDX 模式（'provider'＝訂閱）；改用 accessModes，讀取用 accessModeOf */
  tdxMode?: string;
}
/** 選用金鑰（加密存在裝置 life.keys，不寫進變更紀錄、不同步） */
export interface LifeKeys { tdx?: TdxKeys | null; cwa?: string | null; /** Open-Meteo 商用金鑰 */ openMeteo?: string | null }

export const DEFAULT_LIFE_SETTINGS: LifeSettings = { locations: [{ id: 'home', label: '家', district: '臺北市大安區' }], rails: [], buses: [], fuel: '95', push: true };

/** 有 TDX 金鑰或訂閱（車班分類才能開） */
export const tdxReady = (a: TdxAccessArg) => !!a && !('blocked' in a);
/** 這台裝置的分類狀態（舊版已設常用車班、站牌時車班預設開） */
export const categoriesOf = (s: LifeSettings, tdx: boolean) => lifeCategories(s.categories, { tdxReady: tdx, hasRails: s.rails.length > 0 || s.buses.length > 0 });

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

/** #87：refreshLife 的每個工作（對應今天頁的卡片） */
export type LifeJobKind = 'weather' | 'air' | 'rail' | 'oil' | 'cwa' | 'invoice' | 'calendar' | 'suspension';
export interface LifeJob { id: string; kind: LifeJobKind }
export interface LifeJobDone extends LifeJob {
  /** 沒有丟例外且結果不是 error */
  ok: boolean;
  status?: LifeResult<unknown>['status'];
  error?: string;
}
export interface RefreshHooks {
  /** 開始前列出這次所有工作（畫面先標「更新中」） */
  onStart?: (jobs: LifeJob[]) => void;
  /** 每個工作一完成就通知（不等其他來源） */
  onResult?: (done: LifeJobDone) => void;
}

/** 各來源回傳的形狀不一：LifeResult、{ result }、或 void */
function summarize(job: LifeJob, value: unknown): LifeJobDone {
  const v = value as { status?: LifeResult<unknown>['status']; error?: string; result?: LifeResult<unknown> | null } | undefined;
  const r = v && 'status' in v ? v : v?.result ?? null;
  if (!r) return { ...job, ok: true };
  return { ...job, ok: r.status !== 'error', status: r.status, ...(r.error ? { error: r.error } : {}) };
}

/**
 * 各來源各自進行（每個完成就 onResult），全部結束後回傳摘要；單一來源卡住或丟例外不影響其他來源。
 * 逾時由 lifeFetcher 處理（預設 10 秒），所以最久也只等到最慢來源的逾時。
 */
export async function refreshLife(f: LifeFetcher, s: LifeSettings, keys: LifeKeys, nowMs: number, mode: LifeMode = 'auto', access: RefreshAccess = {}, hooks: RefreshHooks = {}): Promise<LifeJobDone[]> {
  const rail = 'rail' in access ? access.rail : keys.tdx;
  const today = taipeiDate(nowMs);
  // #64：關閉的分類不發任何請求；停班停課（安全資訊）與辦公日曆（連假、補班）照常
  const cats = categoriesOf(s, tdxReady(rail));
  const on = (id: LifeCategoryId) => categoryOn(cats, id);
  const seen = new Set<string>();
  const jobs: Array<[LifeJob, () => Promise<unknown> | null]> = [];
  for (const loc of s.locations) {
    if (seen.has(loc.district)) continue;
    seen.add(loc.district);
    if (on('weather')) jobs.push([{ id: `weather:${loc.district}`, kind: 'weather' }, () => fetchWeather(f, loc, mode, access.weather)]);
    // #49 空品與天氣同一次排程
    if (on('air')) jobs.push([{ id: `air:${loc.district}`, kind: 'air' }, () => fetchAirQuality(f, loc.district, mode, access.air)]);
  }
  if (on('rail')) for (const r of s.rails) jobs.push([{ id: `rail:${r.id}`, kind: 'rail' }, () => fetchRail(f, r.kind, r.from, r.to, today, mode, rail, nowMs)]);
  if (on('oil')) jobs.push([{ id: 'oil', kind: 'oil' }, () => refreshOil(f, nowMs)]);
  if (keys.cwa && on('weather')) { const k = keys.cwa; jobs.push([{ id: 'cwa', kind: 'cwa' }, () => fetchCwaAlerts(f, k, mode)]); }
  // #49 發票中獎號碼（開獎時程）、辦公日曆（一年一次）、停班停課（有公告 30 分鐘／沒公告 6 小時，只在開 App 時）
  // 食品回收暫停：食藥署資料集 62 的 json 匯出實際是 12 MB 以上的 ZIP（2026-11-20 實測），無法解析且太耗流量
  if (on('invoice')) jobs.push([{ id: 'invoice', kind: 'invoice' }, () => refreshDraws(f, nowMs)]);
  jobs.push(
    [{ id: 'calendar', kind: 'calendar' }, () => refreshCalendar(f, nowMs)],
    [{ id: 'suspension', kind: 'suspension' }, () => fetchSuspension(f, mode)],
  );
  hooks.onStart?.(jobs.map(([j]) => j));
  const notify = (done: LifeJobDone) => { try { hooks.onResult?.(done); } catch { /* 畫面通知失敗不影響更新 */ } };
  return Promise.all(jobs.map(async ([job, start]) => {
    let done: LifeJobDone;
    try {
      done = summarize(job, await start());
    } catch {
      done = { ...job, ok: false, status: 'error', error: 'exception' };
    }
    notify(done);
    return done;
  }));
}

/** 車班頁開著且前景時，每 30 秒呼叫一次；沒有金鑰也沒有訂閱時不查 */
export async function pollBuses(f: LifeFetcher, s: LifeSettings, keys: LifeKeys, nowMs: number, mode: LifeMode = 'auto', busAccess?: TdxAccessArg): Promise<Record<string, LifeResult<BusEta[]>>> {
  const out: Record<string, LifeResult<BusEta[]>> = {};
  const access = busAccess !== undefined ? busAccess : keys.tdx;
  if (!access || 'blocked' in access) return out;
  if (!categoryOn(categoriesOf(s, true), 'rail')) return out;
  for (const b of s.buses) out[b.id] = await fetchBusEta(f, access, b.city, b.stationId, nowMs, mode);
  return out;
}
