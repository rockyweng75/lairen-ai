/** 家庭計劃（data-model §6）：行程與待辦共用；重複、例外、逐次完成；儲蓄目標 */
import { addDays } from './stock';

export type PlanKind = 'Event' | 'Todo';
export type Repeat = 'None' | 'Weekly' | 'Monthly' | 'Yearly';
export type Remind = 'None' | 'OnTime' | 'Min30' | 'Day1';

export const REPEAT_LABEL: Record<Repeat, string> = { None: '不重複', Weekly: '每週', Monthly: '每月', Yearly: '每年' };
export const REMIND_LABEL: Record<Remind, string> = { None: '不提醒', OnTime: '準時', Min30: '30 分鐘前', Day1: '前一天' };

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
  assignees: string[];
}

export function validatePlan(p: Pick<PlanEventLike, 'title' | 'startDate' | 'endDate' | 'repeat' | 'allDay' | 'startTime'>): string | null {
  if (!p.title.trim()) return '請輸入標題';
  if (p.endDate && p.endDate < p.startDate) return '結束日不能早於開始日';
  if (p.endDate && p.endDate !== p.startDate && p.repeat !== 'None') return '多天行程不能設定重複';
  if (!p.allDay && p.startTime && !/^\d{2}:\d{2}$/.test(p.startTime)) return '時間格式應為 HH:MM';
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
