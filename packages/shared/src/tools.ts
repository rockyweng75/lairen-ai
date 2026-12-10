/**
 * 日常小工具（#65）：賣場比價、分帳、新設備耗電評估、計時器。全部在手機上計算，不連網。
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

// ── 新設備耗電評估 ─────────────────────────────────────
/**
 * 台電住宅用電（非時間電價）累進級距，每月度數上限與每度單價 [上限, 夏月, 非夏月]。
 * 出處：台電電價表（2024-04-01 起實施）；雲端無法連到台電網站，擁有者需對照最新電價表更新 TAIPOWER_CHECKED。
 */
export const TAIPOWER_TIERS: ReadonlyArray<readonly [number, number, number]> = [
  [120, 1.68, 1.68], [330, 2.45, 2.16], [500, 3.7, 3.03], [700, 5.04, 4.14], [1000, 6.24, 5.07], [Infinity, 8.46, 6.63],
];
export const TAIPOWER_SOURCE = '台電住宅用電非時間電價（2024-04-01 起）';
/** 擁有者查證日期；null＝尚未查證 */
export const TAIPOWER_CHECKED: string | null = null;

/** 夏月：6/1～9/30 */
export const isSummerMonth = (month: number) => month >= 6 && month <= 9;

/** 每月電費（累進計算，四捨五入到元） */
export function monthlyBill(kwh: number, summer: boolean): number {
  let left = Math.max(0, kwh), prev = 0, sum = 0;
  for (const [up, s, n] of TAIPOWER_TIERS) {
    const q = Math.min(left, up - prev);
    if (q <= 0) break;
    sum += q * (summer ? s : n);
    left -= q;
    prev = up;
  }
  return Math.round(sum);
}

/** 家裡每月用電（度）沒填時的估計值 */
export const POWER_BASE_DEFAULT = 300;
export type DeviceSeason = 'all' | 'summer';
/** 新設備耗電評估的候選設備：功率×每天時數，或能源標章的年耗電量（擇一） */
export interface DeviceCandidate {
  id: string;
  name: string;
  watts?: number | null;
  hoursPerDay?: number | null;
  /** 能源標章「年耗電量」（度／年） */
  yearKwh?: number | null;
  /** 售價（選填，用來算總花費與回本年數） */
  price?: number | null;
  /** all＝全年使用；summer＝只在夏月（6～9 月，例：冷氣） */
  season: DeviceSeason;
}
export interface DeviceEval { monthKwh: number; yearKwh: number; summerMonthCost: number; otherMonthCost: number; yearCost: number }

/** 驗證候選設備；回傳錯誤訊息或 null */
export function checkDevice(c: Omit<DeviceCandidate, 'id'>): string | null {
  if (!c.name.trim()) return '請輸入名稱';
  if (c.yearKwh != null) {
    if (!(c.yearKwh > 0 && c.yearKwh <= 20000)) return '年耗電量需介於 1～20000 度';
  } else {
    if (!(c.watts != null && c.watts > 0 && c.watts <= 20000)) return '功率需介於 1～20000 W';
    if (!(c.hoursPerDay != null && c.hoursPerDay > 0 && c.hoursPerDay <= 24)) return '每天時數需介於 0～24';
  }
  if (c.price != null && !(c.price >= 0 && c.price <= 10_000_000)) return '售價需介於 0～10,000,000';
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

/**
 * 一台新設備每年「多付」的電費：家裡原本每月 base 度，加上這台後的累進電費差額
 * （同樣的度數，家裡用電越多、落在越貴的級距，多付越多）。夏月 4 個月、非夏月 8 個月。
 */
export function evaluateDevice(c: DeviceCandidate, baseKwh: number = POWER_BASE_DEFAULT): DeviceEval {
  const m = deviceMonthKwh(c);
  const base = Math.max(0, baseKwh);
  const summerMonthCost = monthlyBill(base + m, true) - monthlyBill(base, true);
  const otherMonthCost = c.season === 'summer' ? 0 : monthlyBill(base + m, false) - monthlyBill(base, false);
  return { monthKwh: m, yearKwh: r1(m * (c.season === 'summer' ? 4 : 12)), summerMonthCost, otherMonthCost, yearCost: summerMonthCost * 4 + otherMonthCost * 8 };
}

export interface DeviceCompare {
  rows: Array<DeviceEval & { id: string; total: number | null }>;
  /** 一年電費最低（只有一台時為 null） */
  leastPower: number | null;
  /** 售價＋years 年電費最低（有售價的至少兩台才有） */
  leastTotal: number | null;
  /** 較省電但較貴的那台，多花的錢幾年用電費省回來 */
  payback: { efficient: number; cheaper: number; years: number } | null;
}

/** 比較候選設備：一年電費、years 年總花費、回本年數 */
export function compareDevices(list: DeviceCandidate[], baseKwh: number = POWER_BASE_DEFAULT, years = 10): DeviceCompare {
  const rows = list.map((c) => {
    const e = evaluateDevice(c, baseKwh);
    return { ...e, id: c.id, total: c.price != null ? Math.round(c.price + e.yearCost * years) : null };
  });
  const argmin = (xs: Array<number | null>) => {
    let best: number | null = null;
    xs.forEach((x, i) => { if (x != null && (best == null || x < xs[best]!)) best = i; });
    return best;
  };
  const leastPower = rows.length > 1 ? argmin(rows.map((r) => r.yearCost)) : null;
  const priced = rows.filter((r) => r.total != null).length;
  const leastTotal = priced > 1 ? argmin(rows.map((r) => r.total)) : null;
  let payback: DeviceCompare['payback'] = null;
  const cheaper = argmin(list.map((c) => c.price ?? null));
  if (leastPower != null && cheaper != null && leastPower !== cheaper && list[leastPower].price != null) {
    const extra = list[leastPower].price! - list[cheaper].price!;
    const saved = rows[cheaper].yearCost - rows[leastPower].yearCost;
    if (extra > 0 && saved > 0) payback = { efficient: leastPower, cheaper, years: r1(extra / saved) };
  }
  return { rows, leastPower, leastTotal, payback };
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
