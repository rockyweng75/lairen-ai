import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { TRA_STATIONS } from './traStations';
import type { AccessBlocked, TdxAccess } from './entitlement';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/ciphers/utils.js';
import { toBase64Url } from '../sync/crypto';

/**
 * 交通部 TDX：需要自備 Client ID／Secret（BYOK，只存在裝置 life.keys）——台鐵／高鐵當日時刻（一天抓一次）、公車即時到站。
 * 車站清單內建在程式裡（traStations.ts），不在執行時抓取。
 * 端點與欄位依 TDX Swagger 與官方範例（https://github.com/tdxmotc/SampleCode），2026-11-19 查詢。
 */
export const TDX_API = 'https://tdx.transportdata.tw/api/basic';

export type RailKind = 'TRA' | 'THSR';
export interface RailStation { id: string; name: string; county?: string }

/** 台鐵全部車站見 traStations.ts（官方車站基本資料集） */
export { TRA_COUNTIES, TRA_STATIONS } from './traStations';
/** 高鐵車站（TDX StationID） */
export const THSR_STATIONS: readonly RailStation[] = [
  { id: '0990', name: '南港' }, { id: '1000', name: '台北' }, { id: '1010', name: '板橋' }, { id: '1020', name: '桃園' }, { id: '1030', name: '新竹' },
  { id: '1035', name: '苗栗' }, { id: '1040', name: '台中' }, { id: '1043', name: '彰化' }, { id: '1047', name: '雲林' }, { id: '1050', name: '嘉義' },
  { id: '1060', name: '台南' }, { id: '1070', name: '左營' },
];
export const stationsOf = (k: RailKind) => (k === 'TRA' ? TRA_STATIONS : THSR_STATIONS);
export const stationName = (k: RailKind, id: string) => stationsOf(k).find((s) => s.id === id)?.name ?? id;

/** 「台」「臺」視為同字 */
const normStation = (s: string) => s.trim().replace(/台/g, '臺');
/** 依站名搜尋（台／臺不分）；完全相同的排最前面 */
export function searchStations(k: RailKind, q: string): RailStation[] {
  const n = normStation(q);
  if (!n) return [];
  const hits = stationsOf(k).filter((s) => normStation(s.name).includes(n));
  return hits.sort((a, b) => Number(normStation(b.name) === n) - Number(normStation(a.name) === n));
}

/** 只取需要的欄位（$select） */
export function railUrl(kind: RailKind, from: string, to: string, date: string): string {
  return kind === 'TRA'
    ? `${TDX_API}/v3/Rail/TRA/DailyTrainTimetable/OD/${from}/to/${to}/${date}?$format=JSON`
    : `${TDX_API}/v2/Rail/THSR/DailyTimetable/OD/${from}/to/${to}/${date}?$select=DailyTrainInfo,OriginStopTime,DestinationStopTime&$format=JSON`;
}

export interface Departure { trainNo: string; type: string; dep: string; arr: string }

type Name = { Zh_tw?: string } | undefined;
const zh = (n: Name) => n?.Zh_tw ?? '';

/** 台鐵 v3：{ TrainTimetables: [{ TrainInfo: { TrainNo, TrainTypeName }, StopTimes: [{ StationID, DepartureTime, ArrivalTime }] }] } */
export function parseTraTimetable(text: string, from: string, to: string): Departure[] {
  const j = JSON.parse(text) as { TrainTimetables?: Array<{ TrainInfo?: { TrainNo?: string; TrainTypeName?: Name }; StopTimes?: Array<{ StationID?: string; DepartureTime?: string; ArrivalTime?: string }> }> };
  if (!Array.isArray(j.TrainTimetables)) throw new Error('格式不符');
  const out: Departure[] = [];
  for (const t of j.TrainTimetables) {
    const o = t.StopTimes?.find((s) => s.StationID === from);
    const d = t.StopTimes?.find((s) => s.StationID === to);
    if (!o?.DepartureTime || !d?.ArrivalTime) continue;
    out.push({ trainNo: t.TrainInfo?.TrainNo ?? '', type: shortTrainType(zh(t.TrainInfo?.TrainTypeName)), dep: o.DepartureTime.slice(0, 5), arr: d.ArrivalTime.slice(0, 5) });
  }
  return out.sort((a, b) => a.dep.localeCompare(b.dep));
}

/** 高鐵 v2：[{ DailyTrainInfo: { TrainNo }, OriginStopTime: { DepartureTime }, DestinationStopTime: { ArrivalTime } }] */
export function parseThsrTimetable(text: string): Departure[] {
  const j = JSON.parse(text) as Array<{ DailyTrainInfo?: { TrainNo?: string }; OriginStopTime?: { DepartureTime?: string }; DestinationStopTime?: { ArrivalTime?: string } }>;
  if (!Array.isArray(j)) throw new Error('格式不符');
  return j
    .filter((t) => t.OriginStopTime?.DepartureTime && t.DestinationStopTime?.ArrivalTime)
    .map((t) => ({ trainNo: t.DailyTrainInfo?.TrainNo ?? '', type: '高鐵', dep: t.OriginStopTime!.DepartureTime!.slice(0, 5), arr: t.DestinationStopTime!.ArrivalTime!.slice(0, 5) }))
    .sort((a, b) => a.dep.localeCompare(b.dep));
}

/** 「自強(3000)(EMU3000 型電車)」→「自強」 */
export function shortTrainType(name: string): string {
  const m = name.match(/^(自強|莒光|復興|區間快|區間|普快|太魯閣|普悠瑪|觀光)/);
  return m?.[1] ?? ((name.includes('(') ? name.slice(0, name.indexOf('(')) : name) || '台鐵');
}

/** 依時刻表的下一班（hhmm 以後，預設 3 班） */
export function nextDepartures(list: Departure[], hhmm: string, n = 3): Departure[] {
  return list.filter((d) => d.dep >= hhmm).slice(0, n);
}

/**
 * 行程建議出門時間：要在 arriveBy 前到達目的站，取最晚一班可到的車，往前扣到車站的時間（預設 20 分鐘）。
 */
export function suggestLeave(list: Departure[], arriveBy: string, toStationMin = 20): { train: Departure; leave: string } | null {
  const ok = list.filter((d) => d.arr <= arriveBy && d.dep <= d.arr);
  const train = ok[ok.length - 1];
  if (!train) return null;
  const [h, m] = train.dep.split(':').map(Number);
  const mins = h * 60 + m - toStationMin;
  if (mins < 0) return null;
  return { train, leave: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` };
}

/** 免金鑰時刻表（一天一次），經過 lifeFetcher */
/**
 * 當日時刻表。TDX 現在不帶權杖會回 401「Valid API Key Required」（2026-11-20 實測）：
 * 有金鑰時帶權杖（401 換一次權杖再試）；沒有金鑰時不發請求、回傳 needKey。
 */
/**
 * 呼叫 TDX 的方式：自己的金鑰（換權杖、帶 Bearer）、訂閱線上平台（路徑相同，改送到訂閱代理 `<訂閱網址>/tdx/api/basic/...` 並帶解鎖碼），
 * 或不能查的原因（{ blocked }）。也接受直接傳 TdxKeys（等同自己的金鑰）。
 */
export type TdxAccessArg = TdxAccess | TdxKeys | { blocked: AccessBlocked } | null | undefined;

function normAccess(a: TdxAccessArg): { access: TdxAccess } | { blocked: AccessBlocked } {
  if (!a) return { blocked: 'needKey' };
  if ('blocked' in a) return a;
  if ('kind' in a) return { access: a };
  return { access: { kind: 'byok', keys: a } };
}

interface TdxGet<T> { key: string; source: 'tdxTimetable' | 'tdxBus'; url: string; ttl: number; mode: LifeMode; parse: (t: string) => T }

async function tdxGet<T>(f: LifeFetcher, arg: TdxAccessArg, nowMs: number, base: TdxGet<T>): Promise<LifeResult<T>> {
  const cacheOnly = () => f.request({ ...base, mode: 'cacheOnly' });
  if (base.mode === 'cacheOnly') return cacheOnly();
  const n = normAccess(arg);
  if ('blocked' in n) {
    const cached = await cacheOnly();
    return cached.data ? cached : { ...cached, status: 'error', error: n.blocked };
  }
  const a = n.access;
  if (a.kind === 'subscription') {
    return f.request({ ...base, url: base.url.replace(TDX_API, `${a.baseUrl}/api/basic`), init: { headers: { accept: 'application/json', 'x-unlock-code': a.code } } });
  }
  const go = (token: string) => f.request({ ...base, init: { headers: { accept: 'application/json', authorization: `Bearer ${token}` } } });
  const token = await tdxToken(f, a.keys, nowMs);
  if (!token) return { ...(await cacheOnly()), status: 'error', error: 'unauthorized' };
  const r = await go(token);
  if (r.error !== 'unauthorized') return r;
  const fresh = await tdxToken(f, a.keys, nowMs, true);
  return fresh ? go(fresh) : r;
}

/**
 * 當日時刻表。TDX 不帶權杖會回 401「Valid API Key Required」（2026-11-20 實測）：
 * 自己的金鑰帶權杖（401 換一次權杖再試）；訂閱走訂閱代理；不能查時不發請求、回傳原因（needKey／locked／subscriptionUnavailable）。
 */
export function fetchRail(
  f: LifeFetcher, kind: RailKind, from: string, to: string, date: string, mode: LifeMode = 'auto',
  access?: TdxAccessArg, nowMs: number = Date.now(),
): Promise<LifeResult<Departure[]>> {
  return tdxGet(f, access, nowMs, {
    key: `rail.${kind}.${from}.${to}.${date}`, source: 'tdxTimetable', url: railUrl(kind, from, to, date), ttl: LIFE_TTL.timetable, mode,
    parse: (t: string) => (kind === 'TRA' ? parseTraTimetable(t, from, to) : parseThsrTimetable(t)),
  });
}

// ── 公車即時到站（自己的金鑰或訂閱線上平台） ─────────────────────────────

/** TDX 縣市代碼（公車 City） */
export const BUS_CITIES = [
  { id: 'Taipei', name: '臺北市' }, { id: 'NewTaipei', name: '新北市' }, { id: 'Keelung', name: '基隆市' }, { id: 'Taoyuan', name: '桃園市' },
  { id: 'Hsinchu', name: '新竹市' }, { id: 'HsinchuCounty', name: '新竹縣' }, { id: 'Taichung', name: '臺中市' }, { id: 'Tainan', name: '臺南市' },
  { id: 'Kaohsiung', name: '高雄市' }, { id: 'Chiayi', name: '嘉義市' }, { id: 'YilanCounty', name: '宜蘭縣' }, { id: 'ChanghuaCounty', name: '彰化縣' },
] as const;

/** 以「站位」（StationID）為單位一次取多條路線，只取需要的欄位 */
export function busEtaUrl(city: string, stationId: string): string {
  return `${TDX_API}/v2/Bus/EstimatedTimeOfArrival/City/${city}/PassThrough/Station/${encodeURIComponent(stationId)}?$select=RouteName,Direction,EstimateTime,StopStatus,NextBusTime&$format=JSON`;
}

export interface BusEta { route: string; direction: number; minutes: number | null; label: string }

const STOP_STATUS: Record<number, string> = { 1: '尚未發車', 2: '交管不停靠', 3: '末班車已過', 4: '今日未營運' };

/** EstimateTime 是秒；StopStatus 0 正常 */
export function parseBusEta(text: string): BusEta[] {
  const j = JSON.parse(text) as Array<{ RouteName?: Name; Direction?: number; EstimateTime?: number; StopStatus?: number; NextBusTime?: string }>;
  if (!Array.isArray(j)) throw new Error('格式不符');
  return j
    .map((r) => {
      const sec = typeof r.EstimateTime === 'number' ? r.EstimateTime : null;
      const minutes = sec === null ? null : Math.floor(sec / 60);
      const label = minutes !== null && (r.StopStatus ?? 0) === 0 ? (minutes <= 1 ? '即將進站' : `${minutes} 分`) : r.NextBusTime ? `${r.NextBusTime.slice(11, 16)} 發車` : STOP_STATUS[r.StopStatus ?? -1] ?? '—';
      return { route: zh(r.RouteName), direction: r.Direction ?? 0, minutes: (r.StopStatus ?? 0) === 0 ? minutes : null, label };
    })
    .sort((a, b) => (a.minutes ?? 9999) - (b.minutes ?? 9999) || a.route.localeCompare(b.route));
}

export interface TdxKeys { clientId: string; clientSecret: string }
/** clientId 只存雜湊（#93：家人分享的金鑰不在一般快取留下 Client ID） */
interface TdxToken { token: string; expiresAt: number; clientId: string }
export const tdxClientTag = (clientId: string) => `h:${toBase64Url(sha256(utf8ToBytes(`tdx|${clientId}`))).slice(0, 22)}`;
const TOKEN_KEY = 'tdx.token';

export function parseToken(text: string, nowMs: number, clientId: string): TdxToken {
  const j = JSON.parse(text) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error('沒有權杖');
  return { token: j.access_token, expiresAt: nowMs + (j.expires_in ?? 86400) * 1000, clientId: tdxClientTag(clientId) };
}

/** 權杖快取到過期前 1 分鐘；force（收到 401）才重新換 */
export async function tdxToken(f: LifeFetcher, keys: TdxKeys, nowMs: number, force = false): Promise<string | null> {
  const c = await f.cached<TdxToken>(TOKEN_KEY);
  if (!force && c && c.data.clientId === tdxClientTag(keys.clientId) && c.data.expiresAt - 60_000 > nowMs) return c.data.token;
  const body = `grant_type=client_credentials&client_id=${encodeURIComponent(keys.clientId)}&client_secret=${encodeURIComponent(keys.clientSecret)}`;
  const r = await f.request({
    key: TOKEN_KEY, source: 'tdxToken', url: LIFE_SOURCES.tdxToken.endpoint, ttl: 0, force: true,
    init: { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body },
    parse: (t) => parseToken(t, nowMs, keys.clientId),
  });
  return r.status === 'fresh' && r.data ? r.data.token : null;
}

/** 公車到站：權杖過期（401）時換一次權杖再試 */
export function fetchBusEta(f: LifeFetcher, access: TdxAccessArg, city: string, stationId: string, nowMs: number, mode: LifeMode = 'auto'): Promise<LifeResult<BusEta[]>> {
  return tdxGet(f, access, nowMs, { key: `bus.${city}.${stationId}`, source: 'tdxBus', url: busEtaUrl(city, stationId), ttl: LIFE_TTL.busEta, mode, parse: parseBusEta });
}

/** 測試連線用：換權杖成功即可 */
export async function testTdxKeys(f: LifeFetcher, keys: TdxKeys, nowMs: number): Promise<boolean> {
  return !!(await tdxToken(f, keys, nowMs, true));
}
