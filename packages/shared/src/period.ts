/**
 * 紀錄畫面的日期分組與期間篩選（issue #36）。全部以台北時區的日期字串（YYYY-MM-DD）計算。
 */
import { addDays, daysBetween, todayTaipei } from './stock';

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

/** 時間戳記（ISO）→ 台北日期 */
export const taipeiDay = (iso: string): string => todayTaipei(new Date(iso));

/** 星期幾（0＝週日） */
export function weekdayOf(date: string): number {
  return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))).getUTCDay();
}

/** 月份標題：2026 年 11 月 */
export const monthTitle = (month: string): string => `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5, 7))} 月`;

/** 日期標題：今天・11/17（二）、昨天・11/16（一）、11/12（四）；不同年加上年份 */
export function dayTitle(date: string, today: string): string {
  const md = `${date.slice(0, 4) !== today.slice(0, 4) ? `${Number(date.slice(0, 4))}/` : ''}${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}（${WEEKDAY[weekdayOf(date)]}）`;
  const d = daysBetween(date, today);
  return d === 0 ? `今天・${md}` : d === 1 ? `昨天・${md}` : md;
}

export interface DayGroup<T> { date: string; label: string; rows: T[] }
export interface MonthGroup<T> { month: string; label: string; count: number; total: number; rows: T[]; days: Array<DayGroup<T>> }

/** 依日期分組（輸入已依日期由新到舊排序；不排序，保留原本順序） */
export function groupByDay<T>(list: readonly T[], today: string, dateOf: (r: T) => string): Array<DayGroup<T>> {
  const out: Array<DayGroup<T>> = [];
  for (const r of list) {
    const date = dateOf(r);
    let g = out[out.length - 1];
    if (!g || g.date !== date) {
      g = { date, label: dayTitle(date, today), rows: [] };
      out.push(g);
    }
    g.rows.push(r);
  }
  return out;
}

/** 依月份分組，每月附筆數、金額（amountOf 回傳 null 的不計）與日期分組 */
export function groupByMonth<T>(list: readonly T[], today: string, dateOf: (r: T) => string, amountOf?: (r: T) => number | null | undefined): Array<MonthGroup<T>> {
  const out: Array<MonthGroup<T>> = [];
  for (const r of list) {
    const month = dateOf(r).slice(0, 7);
    let g = out[out.length - 1];
    if (!g || g.month !== month) {
      g = { month, label: monthTitle(month), count: 0, total: 0, rows: [], days: [] };
      out.push(g);
    }
    g.rows.push(r);
    g.count++;
    g.total += amountOf?.(r) ?? 0;
  }
  for (const g of out) g.days = groupByDay(g.rows, today, dateOf);
  return out;
}

// ── 期間 ─────────────────────────────────────

export type PeriodKind = 'all' | 'week' | 'month' | 'lastMonth' | 'custom';
export interface Period { kind: PeriodKind; from?: string; to?: string }
export interface DateRange { from: string | null; to: string | null }

export const PERIOD_LABEL: Record<PeriodKind, string> = { all: '全部期間', week: '本週', month: '本月', lastMonth: '上個月', custom: '自訂期間' };

const monthEnd = (month: string): string => addDays(`${nextMonth(month)}-01`, -1);
function nextMonth(month: string): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
function prevMonth(month: string): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** 期間 → 起訖日（含）；本週從週一算起到週日；全部＝不限 */
export function periodRange(p: Period, today: string): DateRange {
  switch (p.kind) {
    case 'week': {
      const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
      return { from: monday, to: addDays(monday, 6) };
    }
    case 'month': {
      const m = today.slice(0, 7);
      return { from: `${m}-01`, to: monthEnd(m) };
    }
    case 'lastMonth': {
      const m = prevMonth(today.slice(0, 7));
      return { from: `${m}-01`, to: monthEnd(m) };
    }
    case 'custom': {
      const a = p.from ?? null;
      const b = p.to ?? null;
      return a && b && a > b ? { from: b, to: a } : { from: a, to: b };
    }
    default:
      return { from: null, to: null };
  }
}

export const inRange = (date: string, r: DateRange): boolean => (!r.from || date >= r.from) && (!r.to || date <= r.to);

/** 依期間篩選 */
export function filterByPeriod<T>(list: readonly T[], p: Period, today: string, dateOf: (r: T) => string): T[] {
  const r = periodRange(p, today);
  return list.filter((x) => inRange(dateOf(x), r));
}

/** 期間的說明文字：11/1–11/30 */
export function periodText(p: Period, today: string): string {
  const r = periodRange(p, today);
  if (!r.from && !r.to) return PERIOD_LABEL.all;
  const f = (d: string) => `${d.slice(0, 4) !== today.slice(0, 4) ? `${Number(d.slice(0, 4))}/` : ''}${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  return `${r.from ? f(r.from) : '最早'}–${r.to ? f(r.to) : '今天'}`;
}
