/**
 * 日常小工具（#65）：賣場比價、分帳、新設備耗電評估（度數）、計時器。全部在手機上計算，不連網。
 * 寫入（加採購、記帳、設備功率）由 App 的 mutations 處理，這裡只放純計算。
 */
import { toBase, type UnitConversionLike } from './stock';

// ── 賣場比價 ─────────────────────────────────────
type UnitGroup = 'volume' | 'weight' | `count:${string}`;
const METRIC: Record<string, { group: 'volume' | 'weight'; factor: number }> = {
  ml: { group: 'volume', factor: 1 }, 毫升: { group: 'volume', factor: 1 }, cc: { group: 'volume', factor: 1 },
  l: { group: 'volume', factor: 1000 }, 公升: { group: 'volume', factor: 1000 },
  g: { group: 'weight', factor: 1 }, 公克: { group: 'weight', factor: 1 }, 克: { group: 'weight', factor: 1 },
  kg: { group: 'weight', factor: 1000 }, 公斤: { group: 'weight', factor: 1000 }, 斤: { group: 'weight', factor: 600 }, 兩: { group: 'weight', factor: 37.5 },
};
/** 比價常用單位（入、抽、捲等只能和同單位比） */
export const COMPARE_UNITS = ['ml', 'l', 'g', 'kg', '斤', '入', '抽', '捲', '片', '個', '包', '顆', '罐', '瓶'] as const;

export function unitInfo(unit: string): { group: UnitGroup; factor: number; per: number; label: string } {
  const u = unit.trim();
  const m = METRIC[u.toLowerCase()] ?? METRIC[u];
  if (m) return { group: m.group, factor: m.factor, per: 100, label: m.group === 'volume' ? '100 ml' : '100 g' };
  return { group: `count:${u}`, factor: 1, per: 1, label: `1 ${u}` };
}

export interface Offer { price: number; size: number; unit: string; label?: string }
export interface OfferResult { index: number; perUnit: number | null; label: string }
export interface CompareResult { rows: OfferResult[]; best: number | null; error: string | null; /** 最划算比第二名便宜多少（比例） */ saving: number | null }

/** 換算每單位價格（容量每 100 ml、重量每 100 g、計數每 1 個）並找出最划算 */
export function compareOffers(offers: Offer[]): CompareResult {
  const valid = offers.map((o, i) => ({ o, i })).filter(({ o }) => o.price > 0 && o.size > 0 && o.unit.trim());
  if (valid.length < 2) return { rows: [], best: null, error: '至少輸入兩個選項的價格與容量', saving: null };
  const groups = new Set(valid.map(({ o }) => unitInfo(o.unit).group));
  if (groups.size > 1) return { rows: [], best: null, error: '單位不同類，無法比較（例如 ml 和 g、包和抽）', saving: null };
  const info = unitInfo(valid[0].o.unit);
  const rows = offers.map((o, i) => {
    const ok = valid.some((v) => v.i === i);
    const per = ok ? (o.price / (o.size * unitInfo(o.unit).factor)) * info.per : null;
    return { index: i, perUnit: per == null ? null : Math.round(per * 100) / 100, label: info.label };
  });
  const sorted = rows.filter((r) => r.perUnit != null).sort((a, b) => a.perUnit! - b.perUnit!);
  const best = sorted[0].index;
  const saving = sorted[1].perUnit! > 0 && sorted[1].perUnit !== sorted[0].perUnit ? Math.round((1 - sorted[0].perUnit! / sorted[1].perUnit!) * 1000) / 1000 : null;
  return { rows, best, error: null, saving };
}

/** 選項換成物品基本單位的單價（和購買紀錄比較）；單位換不過去回傳 null */
export function offerPerItemBase(o: Offer, item: { baseUnit: string; conversions: UnitConversionLike[] }): number | null {
  if (!(o.price > 0 && o.size > 0)) return null;
  let qty = toBase(o.size, item.baseUnit, item.conversions, o.unit);
  if (qty == null) {
    const a = unitInfo(o.unit), b = unitInfo(item.baseUnit);
    if (a.group === b.group && !a.group.startsWith('count:')) qty = (o.size * a.factor) / b.factor;
  }
  return qty ? o.price / qty : null;
}

/** 和購買紀錄比：上次、平均、最低，差幾 %（正數＝比較貴） */
export function versusHistory(price: number, history: number[]): { latest: number; average: number; min: number; vsLatest: number; vsAverage: number; vsMin: number } | null {
  if (!history.length || !(price > 0)) return null;
  const latest = history[history.length - 1], average = history.reduce((n, x) => n + x, 0) / history.length, min = Math.min(...history);
  const pct = (b: number) => (b > 0 ? Math.round((price / b - 1) * 1000) / 1000 : 0);
  return { latest, average, min, vsLatest: pct(latest), vsAverage: pct(average), vsMin: pct(min) };
}

// ── 分帳 ─────────────────────────────────────────
export type SplitMode = 'equal' | 'ratio' | 'each';
export interface SplitInput {
  total: number;
  mode: SplitMode;
  /** 人數（equal）或每個人的比例（ratio）或每個人的金額（each） */
  people: number;
  weights?: number[];
  amounts?: number[];
  /** 取整到 1 元或 10 元；零頭由第 1 位（付款人）吸收 */
  roundTo?: 1 | 10;
}

/** 分帳：每人份額都是整數、加總一定等於總額；零頭給第 1 位（付款的人） */
export function splitBill(input: SplitInput): { shares: number[] } | { error: string } {
  const total = Math.round(input.total);
  if (!(total > 0)) return { error: '請輸入總額' };
  const step = input.roundTo ?? 1;
  if (input.mode === 'each') {
    const a = (input.amounts ?? []).map((x) => Math.round(x || 0));
    if (a.length < 2) return { error: '至少兩個人' };
    const sum = a.reduce((n, x) => n + x, 0);
    if (sum !== total) return { error: `各付各的加總 ${sum} 元，和總額 ${total} 元不同` };
    return { shares: a };
  }
  const n = input.mode === 'equal' ? Math.floor(input.people) : (input.weights ?? []).length;
  if (n < 2) return { error: '至少兩個人' };
  if (n > 50) return { error: '最多 50 人' };
  const w = input.mode === 'equal' ? Array<number>(n).fill(1) : input.weights!.map((x) => Math.max(0, x || 0));
  const W = w.reduce((a, b) => a + b, 0);
  if (!(W > 0)) return { error: '比例需大於 0' };
  const shares = w.map((x) => Math.floor((total * x) / W / step) * step);
  shares[0] += total - shares.reduce((a, b) => a + b, 0);
  return { shares };
}

// ── 新設備耗電評估（只算度數，不算電費）────────────────
export type DeviceSeason = 'all' | 'summer';
/** 候選設備：功率×每天時數，或能源標章的年耗電量（擇一） */
export interface DeviceCandidate {
  id: string;
  name: string;
  watts?: number | null;
  hoursPerDay?: number | null;
  /** 能源標章「年耗電量」（度／年） */
  yearKwh?: number | null;
  /** all＝全年使用；summer＝只在夏天（6～9 月，例：冷氣） */
  season: DeviceSeason;
}

/** 驗證候選設備；回傳錯誤訊息或 null */
export function checkDevice(c: Omit<DeviceCandidate, 'id'>): string | null {
  if (!c.name.trim()) return '請輸入名稱';
  if (c.yearKwh != null) {
    if (!(c.yearKwh > 0 && c.yearKwh <= 20000)) return '年耗電量需介於 1～20000 度';
  } else {
    if (!(c.watts != null && c.watts > 0 && c.watts <= 20000)) return '功率需介於 1～20000 W';
    if (!(c.hoursPerDay != null && c.hoursPerDay > 0 && c.hoursPerDay <= 24)) return '每天時數需介於 0～24';
  }
  return null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** 使用月份的每月度數：年耗電量平均到使用月份；否則功率×時數×30 天 */
export function deviceMonthKwh(c: DeviceCandidate): number {
  const months = c.season === 'summer' ? 4 : 12;
  if (c.yearKwh != null && c.yearKwh > 0) return r1(c.yearKwh / months);
  if (!c.watts || !c.hoursPerDay) return 0;
  return r1((c.watts * Math.min(24, c.hoursPerDay) * 30) / 1000);
}

/** 一年度數：標章年耗電量直接用；否則每月度數×使用月份（全年 12、夏天 4） */
export function deviceYearKwh(c: DeviceCandidate): number {
  if (c.yearKwh != null && c.yearKwh > 0) return r1(c.yearKwh);
  return r1(deviceMonthKwh(c) * (c.season === 'summer' ? 4 : 12));
}

export interface DeviceCompare {
  rows: Array<{ id: string; monthKwh: number; yearKwh: number; /** 比最省電的一年多幾度 */ moreThanBest: number }>;
  /** 一年度數最少（只有一台時為 null） */
  best: number | null;
}

/** 比較候選設備的度數 */
export function compareDevices(list: DeviceCandidate[]): DeviceCompare {
  const base = list.map((c) => ({ id: c.id, monthKwh: deviceMonthKwh(c), yearKwh: deviceYearKwh(c) }));
  let best: number | null = null;
  if (base.length > 1) base.forEach((r, i) => { if (best == null || r.yearKwh < base[best].yearKwh) best = i; });
  const min = best != null ? base[best].yearKwh : 0;
  return { rows: base.map((r) => ({ ...r, moreThanBest: best != null ? r1(r.yearKwh - min) : 0 })), best };
}

// ── 計時器 ───────────────────────────────────────
export interface TimerPreset { key: string; label: string; minutes: number; /** 可連到設備（結束時記一筆使用） */ asset?: boolean }
export const TIMER_PRESETS: readonly TimerPreset[] = [
  { key: 'rice', label: '煮飯', minutes: 40 }, { key: 'stew', label: '燉煮', minutes: 60 }, { key: 'wash', label: '洗衣', minutes: 50, asset: true },
  { key: 'dry', label: '烘衣', minutes: 60, asset: true }, { key: 'noodle', label: '泡麵', minutes: 3 },
];
export const TIMER_MAX = 8;

/** 剩餘時間（秒）與顯示文字 */
export function timerLeft(endsAt: number, now: number): { sec: number; text: string } {
  const sec = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const pad = (x: number) => String(x).padStart(2, '0');
  return { sec, text: h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}` };
}
