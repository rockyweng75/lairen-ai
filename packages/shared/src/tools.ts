/**
 * 日常小工具（#65）：賣場比價、分帳、電費試算、計時器。全部在手機上計算，不連網。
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

// ── 電費試算 ─────────────────────────────────────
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

export interface Appliance { id: string; name: string; watts: number; hoursPerDay: number }
export interface PowerEstimate {
  totalKwh: number;
  bill: number;
  /** 依耗電排序；cost＝依整體平均單價分攤 */
  rows: Array<Appliance & { kwh: number; share: number; cost: number }>;
}

/** 依設備功率與每日使用時數估算每月度數與電費（30 天） */
export function estimatePower(list: Appliance[], month: number, days = 30): PowerEstimate {
  const rows = list.filter((a) => a.watts > 0 && a.hoursPerDay > 0).map((a) => ({ ...a, kwh: Math.round(((a.watts * Math.min(24, a.hoursPerDay) * days) / 1000) * 10) / 10 }));
  const totalKwh = Math.round(rows.reduce((n, r) => n + r.kwh, 0) * 10) / 10;
  const bill = monthlyBill(totalKwh, isSummerMonth(month));
  const avg = totalKwh > 0 ? bill / totalKwh : 0;
  return {
    totalKwh, bill,
    rows: rows.map((r) => ({ ...r, share: totalKwh > 0 ? Math.round((r.kwh / totalKwh) * 1000) / 1000 : 0, cost: Math.round(r.kwh * avg) })).sort((a, b) => b.kwh - a.kwh),
  };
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
