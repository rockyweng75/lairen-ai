import { addDays, currentTodoOccurrence, goalStatus, isShoppingTrip, occurrencesInRange, todoGroup, tripItems, visibleTo, type PlanEventLike, type TodoGroup } from '@home/shared';
import { homeSummary } from '../inventory/data';
import { shoppingViews, type ShoppingView } from '../ledger/data';
import { restockViews } from '../inventory/usage';
import { liveRows, type SyncState } from '../../data/sync';

export interface PlanRow extends PlanEventLike { isDeleted: boolean; createdAt: string; createdBy: string | null }
export interface GoalRow { id: string; name: string; targetAmount: number; targetDate: string; color: string; startDate: string; isDeleted: boolean; createdAt: string }
export interface DepositRow { id: string; goalId: string; amount: number; date: string; userId: string | null; ledgerEntryId: string; isDeleted: boolean }

function sets(s: SyncState) {
  const exceptions = new Map<string, Set<string>>();
  for (const x of liveRows<{ eventId: string; date: string }>(s, 'planException')) (exceptions.get(x.eventId) ?? exceptions.set(x.eventId, new Set()).get(x.eventId)!).add(x.date);
  const done = new Map<string, Set<string>>();
  for (const x of liveRows<{ eventId: string; date: string }>(s, 'planCompletion')) (done.get(x.eventId) ?? done.set(x.eventId, new Set()).get(x.eventId)!).add(x.date);
  return { exceptions, done };
}

/** 完成與單次刪除（提醒計算用） */
export const planSets = (s: SyncState) => sets(s);

export interface DayItem { event: PlanRow; date: string; occurrence: string; done: boolean; multiDay: boolean }

/** 某段期間的行程與待辦（月曆用） */
export function itemsInRange(s: SyncState, from: string, to: string, member: string | null): DayItem[] {
  const { exceptions, done } = sets(s);
  const out: DayItem[] = [];
  for (const e of liveRows<PlanRow>(s, 'planEvent')) {
    if (!visibleTo(e, member)) continue;
    for (const o of occurrencesInRange(e, from, to, exceptions.get(e.id))) {
      out.push({ event: e, date: o.date, occurrence: o.occurrence, done: !!done.get(e.id)?.has(o.occurrence), multiDay: !!e.endDate && e.endDate !== e.startDate });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? (a.event.startTime ?? '') < (b.event.startTime ?? '') ? -1 : 1 : a.date < b.date ? -1 : 1));
}

export interface TodoView { event: PlanRow; due: string | null; group: TodoGroup }

/** 待辦分組：逾期／今天／7 天內／之後／已完成（已完成只列不重複的） */
export function todoViews(s: SyncState, member: string | null, today: string): TodoView[] {
  const { exceptions, done } = sets(s);
  const out: TodoView[] = [];
  for (const e of liveRows<PlanRow>(s, 'planEvent')) {
    if (e.kind !== 'Todo' || !visibleTo(e, member)) continue;
    const due = currentTodoOccurrence(e, done.get(e.id) ?? new Set(), exceptions.get(e.id) ?? new Set());
    if (!due && e.repeat !== 'None') continue;
    out.push({ event: e, due, group: todoGroup(due, today) });
  }
  return out.sort((a, b) => ((a.due ?? '9999') < (b.due ?? '9999') ? -1 : 1));
}

export interface GoalView extends GoalRow { saved: number; status: ReturnType<typeof goalStatus> }

export function goalViews(s: SyncState, today: string): { goals: GoalView[]; unassigned: number } {
  const goals = liveRows<GoalRow>(s, 'savingsGoal');
  const live = new Set(goals.map((g) => g.id));
  const deposits = liveRows<DepositRow>(s, 'savingsDeposit');
  const sum = (id: string) => deposits.filter((d) => d.goalId === id).reduce((n, d) => n + d.amount, 0);
  return {
    goals: goals.map((g) => ({ ...g, saved: sum(g.id), status: goalStatus(g, sum(g.id), today) })).sort((a, b) => (a.targetDate < b.targetDate ? -1 : 1)),
    // 刪除目標後，已存金額轉回未分配
    unassigned: deposits.filter((d) => !live.has(d.goalId)).reduce((n, d) => n + d.amount, 0),
  };
}

export const tomorrowOf = (d: string) => addDays(d, 1);

// ── 預約採購（#37）──
export interface TripView { event: PlanRow; due: string }

/** 還沒完成的預約採購（每個待辦目前要做的那一次），依日期排序 */
export function tripViews(s: SyncState): TripView[] {
  const { exceptions, done } = sets(s);
  const out: TripView[] = [];
  for (const e of liveRows<PlanRow>(s, 'planEvent')) {
    if (!isShoppingTrip(e)) continue;
    const due = currentTodoOccurrence(e, done.get(e.id) ?? new Set(), exceptions.get(e.id) ?? new Set());
    if (due) out.push({ event: e, due });
  }
  return out.sort((a, b) => (a.due < b.due ? -1 : 1));
}

/** 下一次預約採購（快用完的東西會在這次一起買） */
export const nextTrip = (s: SyncState): TripView | null => tripViews(s)[0] ?? null;

/** 到今天為止該去的預約採購：完成採購時一起打勾 */
export const dueTrips = (s: SyncState, today: string): TripView[] => tripViews(s).filter((t) => t.due <= today);

/** 預約採購的清單（即時）：全部待買，或只選快用完／庫存不足的 */
export function tripShoppingList(s: SyncState, e: Pick<PlanEventLike, 'shoppingScope'>, today: string): ShoppingView[] {
  const rows = shoppingViews(s, () => '');
  if ((e.shoppingScope ?? 'all') === 'all') return rows;
  const low = new Set(homeSummary(s, today).low.map((i) => i.id));
  for (const r of restockViews(s, today, low)) low.add(r.item.id);
  return tripItems(rows, 'low', low);
}
