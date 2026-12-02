/**
 * 紀念日（#80 ③，data-model §6）：每年重複；可用農曆（閏月規則：沒有閏月的年份用一般月份）；
 * 顯示還有幾天與幾歲／第幾年；提前 N 天與當天提醒；可加採購、記帳（需確認）。
 */
import { dateAt, type NotifySettings } from './notifications';
import type { PlanReminder } from './planRemind';
import { lunarLabel, lunarToSolar, solarToLunar } from './lunar';

export type AnniversaryKind = 'Birthday' | 'Wedding' | 'Memorial' | 'Other';
export const ANNIVERSARY_KINDS: readonly AnniversaryKind[] = ['Birthday', 'Wedding', 'Memorial', 'Other'];
export const ANNIVERSARY_KIND_LABEL: Record<AnniversaryKind, string> = { Birthday: '生日', Wedding: '結婚紀念日', Memorial: '紀念日', Other: '其他' };
export const DEFAULT_REMIND_DAYS = [7, 0];
export const REMIND_DAY_CHOICES = [30, 14, 7, 3, 1, 0];

export interface AnniversaryLike {
  id: string;
  name: string;
  kind: AnniversaryKind;
  /** 月、日（農曆時為農曆月日） */
  month: number;
  day: number;
  /** 起始年份（算幾歲／第幾年；農曆時為農曆年） */
  year?: number | null;
  lunar: boolean;
  /** 農曆閏月（那年沒有閏月時用一般月份） */
  leap?: boolean;
  memberId?: string | null;
  /** 提前幾天提醒（0＝當天） */
  remindDays: number[];
  giftBudget?: number | null;
  note?: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function validateAnniversary(a: Omit<AnniversaryLike, 'id'>, thisYear: number): string | null {
  if (!a.name.trim()) return '請輸入名稱';
  if (!Number.isInteger(a.month) || a.month < 1 || a.month > 12) return '月份不正確';
  const max = a.lunar ? 30 : [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][a.month - 1];
  if (!Number.isInteger(a.day) || a.day < 1 || a.day > max) return '日期不正確';
  if (a.year != null && (!Number.isInteger(a.year) || a.year < 1901 || a.year > thisYear)) return `年份需在 1901–${thisYear}`;
  if (a.year != null && !a.lunar && a.month === 2 && a.day === 29 && !isLeapYear(a.year)) return `${a.year} 年沒有 2 月 29 日`;
  if (a.remindDays.some((d) => !Number.isInteger(d) || d < 0 || d > 60)) return '提醒天數需在 0–60';
  if (a.giftBudget != null && !(a.giftBudget >= 0)) return '禮物預算不能是負數';
  return null;
}

/** 某一年（國曆年；農曆時為農曆年）的日期；2/29 在平年取 2/28 */
export function occurrenceIn(a: Pick<AnniversaryLike, 'month' | 'day' | 'lunar' | 'leap'>, year: number): string | null {
  if (a.lunar) return lunarToSolar(year, a.month, a.day, !!a.leap);
  const day = a.month === 2 && a.day === 29 && !isLeapYear(year) ? 28 : a.day;
  return `${year}-${pad(a.month)}-${pad(day)}`;
}

export interface NextAnniversary {
  date: string;
  daysLeft: number;
  /** 第幾次（歲數／第幾年）；沒有起始年份為 null */
  nth: number | null;
}

/** 下一次（含今天）：農曆依農曆年往後找 */
export function nextAnniversary(a: Pick<AnniversaryLike, 'month' | 'day' | 'lunar' | 'leap' | 'year'>, today: string): NextAnniversary | null {
  const base = a.lunar ? solarToLunar(today)?.year : Number(today.slice(0, 4));
  if (!base) return null;
  for (let y = base - 1; y <= base + 2; y++) {
    const date = occurrenceIn(a, y);
    if (!date || date < today) continue;
    return { date, daysLeft: daysBetween(today, date), nth: a.year != null ? y - a.year : null };
  }
  return null;
}

/** 「80 歲」「第 15 年」「10 週年」 */
export function nthLabel(kind: AnniversaryKind, nth: number | null): string | null {
  if (nth == null || nth < 0) return null;
  if (kind === 'Birthday') return `${nth} 歲`;
  if (kind === 'Wedding') return `第 ${nth} 年`;
  return nth === 0 ? '第一年' : `${nth} 週年`;
}

/** 日期文字：「農曆閏六月初一」「12/24」 */
export const anniversaryDateLabel = (a: Pick<AnniversaryLike, 'month' | 'day' | 'lunar' | 'leap'>) => (a.lunar ? `農曆${lunarLabel(a.month, a.day, !!a.leap)}` : `${a.month}/${a.day}`);

export const daysLeftLabel = (n: number) => (n === 0 ? '今天' : n === 1 ? '明天' : `還有 ${n} 天`);

/** 依下一次日期排序 */
export function sortAnniversaries<T extends AnniversaryLike>(list: readonly T[], today: string): Array<T & { next: NextAnniversary | null }> {
  return list.map((a) => ({ ...a, next: nextAnniversary(a, today) })).sort((x, y) => (x.next?.date ?? '9999') < (y.next?.date ?? '9999') ? -1 : (x.next?.date ?? '9999') > (y.next?.date ?? '9999') ? 1 : x.name.localeCompare(y.name));
}

/** 區間內的紀念日（月曆標示） */
export function anniversariesInRange<T extends AnniversaryLike>(list: readonly T[], from: string, to: string): Array<{ date: string; item: T }> {
  const out: Array<{ date: string; item: T }> = [];
  for (const a of list) {
    let cursor = from;
    for (let guard = 0; guard < 5; guard++) {
      const n = nextAnniversary(a, cursor);
      if (!n || n.date > to) break;
      out.push({ date: n.date, item: a });
      cursor = new Date(Date.parse(`${n.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    }
  }
  return out.sort((x, y) => (x.date < y.date ? -1 : 1));
}

/**
 * 提醒（沿用家庭計劃提醒的推播）：提前 N 天與當天，時間＝個人摘要時間；全家都收到（依通知規則「誰收到」）。
 * key `anniv:<id>:<日期>:<提前天數>`，當天結束後消失。
 */
export function anniversaryReminders(list: readonly AnniversaryLike[], settings: Pick<NotifySettings, 'digestTime'>, nowMs: number, horizonDays = 14): PlanReminder[] {
  const today = new Date(nowMs + 8 * 3600000).toISOString().slice(0, 10);
  const out: PlanReminder[] = [];
  for (const a of list) {
    const n = nextAnniversary(a, today);
    if (!n) continue;
    const nth = nthLabel(a.kind, n.nth);
    for (const d of a.remindDays.length ? a.remindDays : DEFAULT_REMIND_DAYS) {
      const day = new Date(Date.parse(`${n.date}T00:00:00Z`) - d * 86400000).toISOString().slice(0, 10);
      if (day < today || daysBetween(today, day) > horizonDays) continue;
      out.push({
        key: `anniv:${a.id}:${n.date}:${d}`, category: 'Todo', at: dateAt(day, settings.digestTime), owners: [], ownersOnly: false,
        title: d === 0 ? `今天是${a.name}` : `${a.name}${d === 1 ? '明天' : `還有 ${d} 天`}`,
        body: [`${Number(n.date.slice(5, 7))}/${Number(n.date.slice(8))}`, nth, a.giftBudget ? `禮物預算 NT$ ${a.giftBudget.toLocaleString('en-US')}` : null].filter(Boolean).join('・'),
        url: `/anniversaries?open=${a.id}`, ref: { anniversaryId: a.id, date: n.date }, until: Date.parse(`${n.date}T23:59:59+08:00`),
      });
    }
  }
  return out;
}
