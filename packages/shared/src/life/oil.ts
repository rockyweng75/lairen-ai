import type { LifeFetcher, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { shiftDate, taipeiDate, taipeiMs, taipeiWeekday } from './time';
import { tagBlocks, tagInner } from './markup';

/**
 * 中油公開牌價（政府資料開放平臺 6339「中油主產品牌價」，OpenAPI：vipmbr.cpc.com.tw/openData）。
 * 回應為 JSON 陣列，欄位：型別名稱（汽柴油零售）、產品名稱、參考牌價_金額、牌價生效日期。2026-11-19 查詢。
 * 時程：中油週日中午 12 時公布下週調幅、週一 0 時生效；週六只有媒體估算，沒有免費穩定的結構化來源。
 */
export type FuelKey = '92' | '95' | '98' | 'diesel';
export const FUEL_KEYS: readonly FuelKey[] = ['92', '95', '98', 'diesel'];
export const FUEL_LABEL: Record<FuelKey, string> = { '92': '92', '95': '95', '98': '98', diesel: '超柴' };

export interface OilPrice { effective: string; prices: Partial<Record<FuelKey, number>> }

function fuelOf(name: string): FuelKey | null {
  if (/超級柴油|高級柴油|^柴油/.test(name)) return 'diesel';
  if (/酒精/.test(name)) return null;
  const m = name.match(/(92|95|98)\s*無鉛/);
  return m ? (m[1] as FuelKey) : null;
}

/** 「2026/11/16」「2026-11-16T00:00:00」「115/11/16」「1151116」（中油實際回傳）「20261116」→ YYYY-MM-DD */
export function normalizeDate(s: string): string | null {
  const m = s.trim().match(/^(\d{2,4})[/-](\d{1,2})[/-](\d{1,2})/) ?? s.trim().match(/^(\d{3,4})(\d{2})(\d{2})$/);
  if (!m) return null;
  let y = Number(m[1]);
  if (y < 1911) y += 1911;
  return `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

export function parseCpcPrices(text: string): OilPrice {
  const j = JSON.parse(text) as unknown;
  const rows = (Array.isArray(j) ? j : Object.values(j as Record<string, unknown>).find(Array.isArray) ?? []) as Array<Record<string, unknown>>;
  const prices: Partial<Record<FuelKey, number>> = {};
  let effective: string | null = null;
  for (const r of rows) {
    const type = String(r['型別名稱'] ?? '');
    if (type && !type.includes('汽柴油')) continue;
    const key = fuelOf(String(r['產品名稱'] ?? ''));
    const price = Number(String(r['參考牌價_金額'] ?? r['參考牌價'] ?? '').replace(/[^\d.]/g, ''));
    if (!key || !(price > 0) || prices[key] !== undefined) continue;
    prices[key] = price;
    const d = normalizeDate(String(r['牌價生效日期'] ?? r['牌價生效時間'] ?? ''));
    if (d && (!effective || d > effective)) effective = d;
  }
  if (!Object.keys(prices).length || !effective) throw new Error('沒有汽柴油牌價');
  return { effective, prices };
}

// ── 抓取時程 ─────────────────────────────

/** 目前所在的「油價週」起點：最近一次（含現在）的週日 12:30 台北時間 */
export function oilWindowStart(nowMs: number): number {
  const date = taipeiDate(nowMs);
  const sunday = shiftDate(date, -taipeiWeekday(nowMs));
  const start = taipeiMs(sunday, '12:30');
  return start <= nowMs ? start : start - 7 * 86400_000;
}

export interface OilFetchLog { attempts: number[]; lastSuccess: number | null; /** 上次補抓歷史牌價的時間（失敗時 7 天後再試） */ backfilledAt?: number | null }

// ── 歷史牌價（新安裝時補齊最近幾週，才能馬上看出漲跌） ──

/**
 * 中油 WebService 歷史牌價（GET，回 XML DataSet）：prodid 1＝92、2＝95、3＝98、4＝超級／高級柴油。
 * 每個產品約 280 KB（1999 年至今），只在歷史不足兩週時補抓一次。2026-11-22 實測。
 */
export const OIL_HISTORY_PRODID: Record<FuelKey, string> = { '92': '1', '95': '2', '98': '3', diesel: '4' };
export const oilHistoryUrl = (fuel: FuelKey) => `https://vipmbr.cpc.com.tw/CPCSTN/ListPriceWebService.asmx/getCPCMainProdListPrice_Historical?prodid=${OIL_HISTORY_PRODID[fuel]}`;

/** 歷史 XML → [{ effective, price }]（只取最近 keep 筆） */
export function parseCpcHistory(xml: string, keep = OIL_HISTORY_KEEP): Array<{ effective: string; price: number }> {
  const out: Array<{ effective: string; price: number }> = [];
  for (const block of tagBlocks(xml, ['tbTable'], false)) {
    const body = tagInner(block);
    const at = /<牌價生效時間>(\d{4}-\d{2}-\d{2})/.exec(body)?.[1];
    const price = Number(/<參考牌價>([\d.]+)<\/參考牌價>/.exec(body)?.[1]);
    if (at && price > 0) out.push({ effective: at, price });
  }
  if (!out.length) throw new Error('沒有歷史牌價');
  return out.sort((a, b) => a.effective.localeCompare(b.effective)).slice(-keep);
}

/** 各油品的歷史合併成每週牌價 */
export function historyToPrices(byFuel: Partial<Record<FuelKey, Array<{ effective: string; price: number }>>>): OilPrice[] {
  const map = new Map<string, OilPrice>();
  for (const k of FUEL_KEYS) for (const h of byFuel[k] ?? []) {
    const p = map.get(h.effective) ?? { effective: h.effective, prices: {} };
    p.prices[k] = h.price;
    map.set(h.effective, p);
  }
  return [...map.values()].sort((a, b) => a.effective.localeCompare(b.effective));
}

/** 歷史不足兩週時補抓四種油品的歷史牌價（成功後歷史就夠了，不會再抓；失敗 7 天後再試） */
async function backfillOil(f: LifeFetcher, nowMs: number, log: OilFetchLog): Promise<OilFetchLog> {
  const hist = (await f.cached<OilPrice[]>(OIL_HISTORY_KEY))?.data ?? [];
  if (hist.length >= 2) return log;
  // 補抓失敗（例：端點改版）時 7 天後才再試，避免每天浪費 4 次、約 1 MB
  if (log.backfilledAt && nowMs - log.backfilledAt < 7 * 86400_000) return log;
  const byFuel: Partial<Record<FuelKey, Array<{ effective: string; price: number }>>> = {};
  let sent = false;
  for (const k of FUEL_KEYS) {
    const r = await f.request({ key: `oil.history.${k}`, source: 'oilHistory', url: oilHistoryUrl(k), ttl: LIFE_TTL.oil, force: true, parse: (t) => parseCpcHistory(t) });
    if (r.status !== 'disabled' && r.status !== 'offline' && r.status !== 'budget' && r.status !== 'paused' && r.status !== 'deferred') sent = true;
    if (r.data) byFuel[k] = r.data;
  }
  if (!sent) return log;
  const merged = historyToPrices(byFuel).reduce((acc, p) => mergeOilHistory(acc, p), hist);
  if (merged.length) await f.writeCache(OIL_HISTORY_KEY, merged);
  return { ...log, backfilledAt: nowMs };
}

/**
 * 該不該抓油價：
 * - 週日 12:30 前不抓（還在上一個油價週，已經有資料）
 * - 週日 12:30 後第一次開 App 抓一次；拿到就整週不再抓
 * - 週日沒抓到（沒開 App、失敗）才在週一（或之後第一次開 App）補抓一次——每週最多 2 次
 */
export function oilFetchDue(nowMs: number, log: OilFetchLog): boolean {
  const w = oilWindowStart(nowMs);
  if (log.lastSuccess !== null && log.lastSuccess >= w) return false;
  const inWindow = log.attempts.filter((a) => a >= w);
  if (inWindow.length >= 2) return false;
  const sunday = taipeiDate(w);
  const sundayTries = inWindow.filter((a) => taipeiDate(a) === sunday).length;
  if (taipeiDate(nowMs) === sunday) return sundayTries === 0;
  return inWindow.length - sundayTries === 0;
}

const OIL_LOG_KEY = 'oil.log';
const OIL_HISTORY_KEY = 'oil.history';

/** 依時程抓油價；成功時累積到週歷史（最多 OIL_HISTORY_KEEP 週）；歷史不足兩週時補抓中油歷史牌價 */
export async function refreshOil(f: LifeFetcher, nowMs: number): Promise<{ fetched: boolean; result: LifeResult<OilPrice> | null }> {
  const log0 = (await f.cached<OilFetchLog>(OIL_LOG_KEY))?.data ?? { attempts: [], lastSuccess: null };
  if (!oilFetchDue(nowMs, log0)) {
    const log1 = await backfillOil(f, nowMs, log0);
    if (log1 !== log0) await f.writeCache(OIL_LOG_KEY, log1);
    return { fetched: false, result: null };
  }
  const log = log0;
  const r = await f.request({ key: 'oil.latest', source: 'oil', url: LIFE_SOURCES.oil.endpoint, ttl: LIFE_TTL.oil, force: true, parse: parseCpcPrices, init: { headers: { accept: 'application/json' } } });
  // 預算、離線、停用等沒有真的送出的不算一次
  if (r.status === 'disabled' || r.status === 'offline' || r.status === 'budget' || r.status === 'paused' || r.status === 'deferred') return { fetched: false, result: r };
  const next: OilFetchLog = { ...log, attempts: [...log.attempts.filter((a) => a >= nowMs - 14 * 86400_000), nowMs], lastSuccess: r.status === 'fresh' ? nowMs : log.lastSuccess };
  if (r.status === 'fresh' && r.data) {
    const hist = (await f.cached<OilPrice[]>(OIL_HISTORY_KEY))?.data ?? [];
    await f.writeCache(OIL_HISTORY_KEY, mergeOilHistory(hist, r.data));
  }
  await f.writeCache(OIL_LOG_KEY, r.status === 'fresh' ? await backfillOil(f, nowMs, next) : next);
  return { fetched: true, result: r };
}

export const oilHistory = async (f: LifeFetcher) => (await f.cached<OilPrice[]>(OIL_HISTORY_KEY))?.data ?? [];

/** 保留的週數（看得到上次調整；中油有時連續好幾週不調整） */
export const OIL_HISTORY_KEEP = 26;

export function mergeOilHistory(hist: OilPrice[], p: OilPrice, keep = OIL_HISTORY_KEEP): OilPrice[] {
  const same = hist.find((h) => h.effective === p.effective);
  // 同一週：新抓到的牌價蓋過歷史（歷史可能缺某些油品）
  const merged: OilPrice = same ? { effective: p.effective, prices: { ...same.prices, ...p.prices } } : p;
  return [...hist.filter((h) => h.effective !== p.effective), merged].sort((a, b) => a.effective.localeCompare(b.effective)).slice(-keep);
}

// ── 漲還是跌 ──

export type OilDirection = 'up' | 'down' | 'flat';
export interface OilChange { fuel: FuelKey; diff: number; direction: OilDirection }

const dirOf = (d: number): OilDirection => (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
const yuan = (d: number) => `${Math.abs(d).toFixed(1).replace(/\.0$/, '')} 元`;

/** 汽油（常用油品，沒設定時 95）與柴油這一期的漲跌 */
export function oilChanges(view: OilView | null, fuel: FuelKey | null): { gasoline: OilChange | null; diesel: OilChange | null } {
  const gas: FuelKey = fuel && fuel !== 'diesel' ? fuel : '95';
  const one = (k: FuelKey): OilChange | null => (view && view.diff[k] !== undefined ? { fuel: k, diff: view.diff[k]!, direction: dirOf(view.diff[k]!) } : null);
  return { gasoline: one(gas), diesel: one('diesel') };
}

/** 一句話：「汽油漲 0.2 元、柴油跌 0.1 元」「不調整」；沒有前一週可比時 null */
export function oilChangeText(c: { gasoline: OilChange | null; diesel: OilChange | null }): string | null {
  const parts: string[] = [];
  for (const [label, x] of [['汽油', c.gasoline], ['柴油', c.diesel]] as const) {
    if (!x) continue;
    parts.push(x.direction === 'flat' ? `${label}不調整` : `${label}${x.direction === 'up' ? '漲' : '跌'} ${yuan(x.diff)}`);
  }
  if (!parts.length) return null;
  if (c.gasoline?.direction === 'flat' && (c.diesel?.direction ?? 'flat') === 'flat') return '不調整';
  return parts.join('、');
}

/** 最近一次有調整的那週（這期不調整時顯示「上次調整」） */
export function lastOilChange(hist: OilPrice[], fuel: FuelKey): { effective: string; diff: number } | null {
  for (let i = hist.length - 1; i > 0; i--) {
    const a = hist[i].prices[fuel];
    const b = hist[i - 1].prices[fuel];
    if (a === undefined || b === undefined) continue;
    const d = Math.round((a - b) * 10) / 10;
    if (d !== 0) return { effective: hist[i].effective, diff: d };
  }
  return null;
}

export interface OilView {
  /** 目前顯示的牌價（下週已公布時是下週） */
  current: OilPrice;
  /** 和前一週比 */
  diff: Partial<Record<FuelKey, number>>;
  /** current 是還沒生效的下週牌價 */
  upcoming: boolean;
  /** 本週（已生效）的牌價 */
  thisWeek: OilPrice | null;
  /** 漲價且還沒生效：提醒週日晚上前加油 */
  fillUpBefore: boolean;
}

export function oilView(hist: OilPrice[], today: string): OilView | null {
  if (!hist.length) return null;
  const current = hist[hist.length - 1];
  const prev = hist.length > 1 ? hist[hist.length - 2] : null;
  const upcoming = current.effective > today;
  const diff: Partial<Record<FuelKey, number>> = {};
  if (prev) for (const k of FUEL_KEYS) if (current.prices[k] !== undefined && prev.prices[k] !== undefined) diff[k] = Math.round((current.prices[k]! - prev.prices[k]!) * 10) / 10;
  const fillUpBefore = upcoming && Object.values(diff).some((d) => (d ?? 0) > 0);
  return { current, diff, upcoming, thisWeek: upcoming ? prev : current, fillUpBefore };
}

/** 加油紀錄帶入當週牌價估算金額（需使用者確認） */
export function estimateFuelCost(view: OilView | null, fuel: FuelKey, liters: number, today: string): number | null {
  if (!view || !(liters > 0)) return null;
  const week = view.current.effective <= today ? view.current : view.thisWeek;
  const p = week?.prices[fuel];
  return p ? Math.round(p * liters) : null;
}
