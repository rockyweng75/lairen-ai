import type { LifeFetcher, LifeResult } from './fetcher';
import { LIFE_SOURCES, LIFE_TTL } from './sources';
import { shiftDate, taipeiDate, taipeiMs, taipeiWeekday } from './time';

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

export interface OilFetchLog { attempts: number[]; lastSuccess: number | null }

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

/** 依時程抓油價；成功時累積到週歷史（最多 8 週，只用每週抓到的結果，不另外抓歷史） */
export async function refreshOil(f: LifeFetcher, nowMs: number): Promise<{ fetched: boolean; result: LifeResult<OilPrice> | null }> {
  const log = (await f.cached<OilFetchLog>(OIL_LOG_KEY))?.data ?? { attempts: [], lastSuccess: null };
  if (!oilFetchDue(nowMs, log)) return { fetched: false, result: null };
  const r = await f.request({ key: 'oil.latest', source: 'oil', url: LIFE_SOURCES.oil.endpoint, ttl: LIFE_TTL.oil, force: true, parse: parseCpcPrices, init: { headers: { accept: 'application/json' } } });
  // 預算、離線、停用等沒有真的送出的不算一次
  if (r.status === 'disabled' || r.status === 'offline' || r.status === 'budget' || r.status === 'paused') return { fetched: false, result: r };
  const next: OilFetchLog = { attempts: [...log.attempts.filter((a) => a >= nowMs - 14 * 86400_000), nowMs], lastSuccess: r.status === 'fresh' ? nowMs : log.lastSuccess };
  await f.writeCache(OIL_LOG_KEY, next);
  if (r.status === 'fresh' && r.data) {
    const hist = (await f.cached<OilPrice[]>(OIL_HISTORY_KEY))?.data ?? [];
    await f.writeCache(OIL_HISTORY_KEY, mergeOilHistory(hist, r.data));
  }
  return { fetched: true, result: r };
}

export const oilHistory = async (f: LifeFetcher) => (await f.cached<OilPrice[]>(OIL_HISTORY_KEY))?.data ?? [];

export function mergeOilHistory(hist: OilPrice[], p: OilPrice, keep = 8): OilPrice[] {
  return [...hist.filter((h) => h.effective !== p.effective), p].sort((a, b) => a.effective.localeCompare(b.effective)).slice(-keep);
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
