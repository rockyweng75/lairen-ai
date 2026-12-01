/** 家庭計劃（data-model §6）：行程與待辦共用；重複、例外、逐次完成；儲蓄目標 */
import { addDays } from './stock';
import type { ModuleKey } from './modules';
import { weekdayOf } from './period';

export type PlanKind = 'Event' | 'Todo';
export type Repeat = 'None' | 'Weekly' | 'Monthly' | 'Yearly';
export type Remind = 'None' | 'OnTime' | 'Min30' | 'Day1' | 'Evening';

export const REPEAT_LABEL: Record<Repeat, string> = { None: '不重複', Weekly: '每週', Monthly: '每月', Yearly: '每年' };
export const REMIND_LABEL: Record<Remind, string> = { None: '不提醒', OnTime: '準時', Min30: '開始前', Day1: '前一天', Evening: '前一天晚上' };
/** 「開始前 N 分鐘」可選的分鐘數（未設定 30） */
export const REMIND_MINUTES = [10, 30, 60] as const;

export interface PlanEventLike {
  id: string;
  kind: PlanKind;
  title: string;
  startDate: string;
  endDate: string | null;
  allDay: boolean;
  startTime: string | null;
  repeat: Repeat;
  remind: Remind;
  /** remind＝Min30 時提前幾分鐘（未設定 30） */
  remindMinutes?: number | null;
  assignees: string[];
  /** 從其他模組轉來的（預約採購、保養、驗車…）；兩邊可互相點回 */
  source?: SourceRef | null;
  /** 預約採購的範圍：全部待買／只選快用完 */
  shoppingScope?: ShoppingScope | null;
  /** 行程要準備的東西（可加進採購清單） */
  prep?: string[] | null;
}

/**
 * 模組關聯的來源（#37）：記在轉出來的資料上，兩邊可以互相點回；
 * 來源模組停用時只顯示 label 文字、不可點。
 */
export interface SourceRef {
  module: ModuleKey;
  kind: 'shopping' | 'schedule' | 'warranty' | 'vehicle' | 'planEvent' | 'poll' | 'anniversary';
  /** 來源資料 id；採購清單是整張清單，沒有 id */
  id: string | null;
  label: string;
}

export type ShoppingScope = 'all' | 'low';

export function validatePlan(p: Pick<PlanEventLike, 'title' | 'startDate' | 'endDate' | 'repeat' | 'allDay' | 'startTime'> & Partial<Pick<PlanEventLike, 'remindMinutes'>>): string | null {
  if (!p.title.trim()) return '請輸入標題';
  if (p.endDate && p.endDate < p.startDate) return '結束日不能早於開始日';
  if (p.endDate && p.endDate !== p.startDate && p.repeat !== 'None') return '多天行程不能設定重複';
  if (!p.allDay && p.startTime && !/^\d{2}:\d{2}$/.test(p.startTime)) return '時間格式應為 HH:MM';
  if (p.remindMinutes != null && !(Number.isInteger(p.remindMinutes) && p.remindMinutes > 0 && p.remindMinutes <= 1440)) return '提前分鐘需在 1–1440 分鐘';
  return null;
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** 第 n 次重複的日期（每月遇到沒有的日子取當月最後一天；2/29 每年取 2/28） */
export function nthOccurrence(start: string, repeat: Repeat, n: number): string {
  if (repeat === 'None' || n === 0) return start;
  if (repeat === 'Weekly') return addDays(start, 7 * n);
  const [y, m, d] = start.split('-').map(Number);
  if (repeat === 'Monthly') {
    const total = m - 1 + n;
    const ny = y + Math.floor(total / 12);
    const nm = (total % 12) + 1;
    return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, daysInMonth(ny, nm))).padStart(2, '0')}`;
  }
  const ny = y + n;
  return `${ny}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonth(ny, m))).padStart(2, '0')}`;
}

/** 區間內的出現日期（含多天行程覆蓋的每一天；排除單次刪除） */
export function occurrencesInRange(e: PlanEventLike, from: string, to: string, exceptions: Set<string> = new Set()): Array<{ date: string; occurrence: string }> {
  const out: Array<{ date: string; occurrence: string }> = [];
  const span = e.endDate ? Math.round((Date.parse(e.endDate) - Date.parse(e.startDate)) / 86400000) : 0;
  for (let n = 0; n < 1000; n++) {
    const occ = nthOccurrence(e.startDate, e.repeat, n);
    if (occ > to) break;
    if (!exceptions.has(occ)) {
      for (let k = 0; k <= span; k++) {
        const d = addDays(occ, k);
        if (d >= from && d <= to) out.push({ date: d, occurrence: occ });
      }
    }
    if (e.repeat === 'None') break;
  }
  return out;
}

/** 成員篩選：選某人顯示他的與全家的 */
export const visibleTo = (e: { assignees: string[] }, member: string | null) => !member || e.assignees.length === 0 || e.assignees.includes(member);

/** 待辦目前要做的那一次：未完成、未刪除的第一次出現 */
export function currentTodoOccurrence(e: PlanEventLike, done: Set<string>, exceptions: Set<string>): string | null {
  for (let n = 0; n < 1000; n++) {
    const occ = nthOccurrence(e.startDate, e.repeat, n);
    if (!done.has(occ) && !exceptions.has(occ)) return occ;
    if (e.repeat === 'None') return null;
  }
  return null;
}

export type TodoGroup = 'overdue' | 'today' | 'week' | 'later' | 'done';
export const TODO_GROUP_LABEL: Record<TodoGroup, string> = { overdue: '逾期', today: '今天', week: '7 天內', later: '之後', done: '已完成' };

export function todoGroup(due: string | null, today: string): TodoGroup {
  if (!due) return 'done';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (due <= addDays(today, 7)) return 'week';
  return 'later';
}

// ── 儲蓄目標 ──────────────────────────────────────
const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

/** 每月需存＝剩餘金額 ÷ 剩餘月數（至少 1 個月）；進度低於時間比例 90% 為落後 */
export function goalStatus(g: { targetAmount: number; targetDate: string; startDate: string }, saved: number, today: string) {
  const remaining = Math.max(0, g.targetAmount - saved);
  const monthsLeft = Math.max(1, monthsBetween(today, g.targetDate));
  const monthly = remaining === 0 ? 0 : Math.ceil(remaining / monthsLeft);
  const total = Math.max(1, Date.parse(g.targetDate) - Date.parse(g.startDate));
  const elapsed = Math.min(1, Math.max(0, (Date.parse(today) - Date.parse(g.startDate)) / total));
  const progress = g.targetAmount > 0 ? Math.min(1, saved / g.targetAmount) : 1;
  return { remaining, monthsLeft, monthly, progress, elapsed, behind: remaining > 0 && progress < elapsed * 0.9, done: remaining === 0, overdue: today > g.targetDate && remaining > 0 };
}

// ── 預約採購（採購清單 → 家庭計劃待辦，#37）────────────
export type TripDay = 'today' | 'tomorrow' | 'sat' | 'sun' | 'pick';
export const TRIP_DAY_LABEL: Record<TripDay, string> = { today: '今天', tomorrow: '明天', sat: '最近週六', sun: '週日', pick: '選日期' };
export type TripRemind = 'None' | 'Evening' | 'Morning10';
export const TRIP_REMIND_LABEL: Record<TripRemind, string> = { None: '不提醒', Evening: '前一天晚上', Morning10: '當天 10:00' };
export const SHOPPING_SCOPE_LABEL: Record<ShoppingScope, string> = { all: '全部待買', low: '只選快用完' };

/** 最近的星期幾（含今天）：0＝週日、6＝週六 */
export function nextWeekday(today: string, dow: number): string {
  return addDays(today, (dow - weekdayOf(today) + 7) % 7);
}

/** 預約日期：今天／明天／最近週六／週日（最近的週日）；選日期時用 picked */
export function tripDate(day: TripDay, today: string, picked?: string | null): string | null {
  if (day === 'today') return today;
  if (day === 'tomorrow') return addDays(today, 1);
  if (day === 'sat') return nextWeekday(today, 6);
  if (day === 'sun') return nextWeekday(today, 0);
  return picked && /^\d{4}-\d{2}-\d{2}$/.test(picked) ? picked : null;
}

/** 提醒選項轉成待辦欄位：當天 10:00 是有時間的準時提醒 */
export function tripRemindFields(r: TripRemind): Pick<PlanEventLike, 'allDay' | 'startTime' | 'remind'> {
  if (r === 'Morning10') return { allDay: false, startTime: '10:00', remind: 'OnTime' };
  return { allDay: true, startTime: null, remind: r === 'Evening' ? 'Evening' : 'None' };
}

/** 預約採購的標題：「週六採購」「11/20 採購」 */
export function tripTitle(date: string, today: string): string {
  if (date === today) return '今天採購';
  if (date === addDays(today, 1)) return '明天採購';
  const diff = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
  if (diff > 0 && diff < 7) return `週${'日一二三四五六'[weekdayOf(date)]}採購`;
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} 採購`;
}

export const isShoppingTrip = (e: { kind: PlanKind; source?: SourceRef | null }) => e.kind === 'Todo' && e.source?.kind === 'shopping';

/** 預約採購要買的東西：全部待買，或只選快用完（自動加入、或在快用完名單裡的物品） */
export function tripItems<T extends { itemId: string | null; source: string }>(rows: T[], scope: ShoppingScope, lowItemIds: Set<string>): T[] {
  if (scope === 'all') return rows;
  return rows.filter((r) => r.source === 'Auto' || (!!r.itemId && lowItemIds.has(r.itemId)));
}

/** 行程要準備的東西：去掉空白、重複，最多 20 項 */
export function parsePrep(text: string): string[] {
  const out: string[] = [];
  for (const x of text.split(/[,，、\n]/)) {
    const v = x.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 20);
}
