import type { LifeFetcher, LifeMode, LifeResult } from './fetcher';
import { LIFE_TTL } from './sources';
import type { Departure } from './tdx';

/**
 * 台鐵官方每日時刻表（臺鐵資料開放平台，免金鑰）：沒有 TDX 金鑰時的台鐵時刻來源。
 * 流程：抓清單頁（約 15 KB，列出每天的 YYYYMMDD.json 下載網址）→ 抓當日檔（約 2 MB）→
 * 只留下常用路線的班次存快取（不存整份檔）。一天一次；新增路線時才再抓一次。
 * 欄位依「鐵路時刻表開發手冊」V1.5：TrainInfos[].{Train, CarClass, TimeInfos[].{Station, Order, DEPTime, ARRTime}}。
 */
export const TRA_ODS_LIST = 'https://ods.railway.gov.tw/tra-ods-web/ods/download/dataResource/railway_schedule/JSON/list';
const ODS_ORIGIN = 'https://ods.railway.gov.tw';

/** 清單頁 → { 'YYYY-MM-DD': 下載網址 } */
export function parseOdsList(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /href="([^"]+)"[^>]*>\s*(\d{4})(\d{2})(\d{2})\.json\s*</g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const url = m[1].startsWith('http') ? m[1].replace(/^http:/, 'https:') : `${ODS_ORIGIN}${m[1]}`;
    out[`${m[2]}-${m[3]}-${m[4]}`] = url;
  }
  if (!Object.keys(out).length) throw new Error('清單沒有時刻表');
  return out;
}

/** CarClass 列車種類代碼 → 簡稱（開發手冊代碼表） */
export function carClassName(code: string): string | null {
  if (code === '1101') return '太魯閣';
  if (code === '1107') return '普悠瑪';
  if (/^110/.test(code)) return '自強';
  if (/^111/.test(code)) return '莒光';
  if (/^112/.test(code)) return '復興';
  if (code === '1132') return '區間快';
  if (/^113/.test(code)) return '區間';
  if (/^114/.test(code)) return '普快';
  if (code === '1152') return null; // 行包專車
  if (/^115/.test(code)) return '普通';
  return null; // 貨車、迴送、調車、試運轉、特種列車
}

export const routeKey = (from: string, to: string) => `${from}-${to}`;

interface OdsDay { TrainInfos?: Array<{ Train?: string; CarClass?: string; TimeInfos?: Array<{ Station?: string; Order?: string; DEPTime?: string; ARRTime?: string }> }> }

/** 當日檔 → 各路線的班次（起站在迄站之前才算；依發車時間排序） */
export function parseOdsDay(text: string, routes: Array<{ from: string; to: string }>): Record<string, Departure[]> {
  const j = JSON.parse(text) as OdsDay;
  if (!Array.isArray(j.TrainInfos)) throw new Error('格式不符');
  const out: Record<string, Departure[]> = Object.fromEntries(routes.map((r) => [routeKey(r.from, r.to), []]));
  for (const t of j.TrainInfos) {
    const type = carClassName(String(t.CarClass ?? ''));
    if (!type || !t.TimeInfos) continue;
    const at = new Map(t.TimeInfos.map((s) => [s.Station, s]));
    for (const r of routes) {
      const o = at.get(r.from);
      const d = at.get(r.to);
      if (!o?.DEPTime || !d?.ARRTime || Number(o.Order) >= Number(d.Order)) continue;
      out[routeKey(r.from, r.to)].push({ trainNo: t.Train ?? '', type, dep: o.DEPTime.slice(0, 5), arr: d.ARRTime.slice(0, 5) });
    }
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.dep.localeCompare(b.dep));
  return out;
}

const dayKey = (date: string) => `tra.ods.${date}`;

/**
 * 抓當日時刻並留下指定路線。已在快取的路線不重抓；有新路線時連同快取裡的舊路線一起重新整理（同一份檔只抓一次）。
 */
export async function fetchTraOds(f: LifeFetcher, routes: Array<{ from: string; to: string }>, date: string, mode: LifeMode = 'auto'): Promise<LifeResult<Record<string, Departure[]>>> {
  const cached = await f.request<Record<string, Departure[]>>({ key: dayKey(date), source: 'traOds', url: '', ttl: LIFE_TTL.timetable, mode: 'cacheOnly', parse: () => ({}) });
  const have = cached.data ?? {};
  const missing = routes.filter((r) => !have[routeKey(r.from, r.to)]);
  if (mode === 'cacheOnly' || (!missing.length && cached.data)) return cached;
  const list = await f.request({ key: 'tra.ods.list', source: 'traOds', url: TRA_ODS_LIST, ttl: 12 * 3600_000, mode, parse: parseOdsList });
  let url = list.data?.[date];
  if (!url && list.status !== 'fresh') {
    // 清單是舊的（還沒有今天）：重抓清單一次
    const again = await f.request({ key: 'tra.ods.list', source: 'traOds', url: TRA_ODS_LIST, ttl: 0, mode, force: true, parse: parseOdsList });
    url = again.data?.[date];
    if (!url) return { ...cached, status: again.status === 'fresh' ? 'error' : again.status, error: again.error ?? 'noData' };
  }
  if (!url) return { ...cached, status: list.status === 'fresh' ? 'error' : list.status, error: list.error ?? 'noData' };
  const all = [...Object.keys(have).map((k) => { const [from, to] = k.split('-'); return { from, to }; }), ...missing];
  return f.request({ key: dayKey(date), source: 'traOds', url, ttl: LIFE_TTL.timetable, mode, force: missing.length > 0, parse: (t) => parseOdsDay(t, all) });
}

