import { formatNtd, formatQuantity, ledgerCategory, shiftMonth, suggestedQuantity, type EntryType } from '@home/shared';
import { itemViews, type ItemView } from '../inventory/data';
import { liveRows, type SyncState } from '../../data/sync';

// ── 資料列型別 ───────────────────────────────────
export interface ShoppingRow {
  id: string; itemId: string | null; name: string; quantity: number; unit: string; source: 'Auto' | 'Manual';
  status: 'Pending' | 'Bought' | 'Cancelled'; checked?: boolean; createdBy: string | null; createdAt: string; isDeleted: boolean;
}
export interface PurchaseRow { id: string; date: string; store: string; paymentMethod: string; total: number | null; ownerUserId: string | null; ledgerEntryId: string | null; operationId: string; isDeleted: boolean; createdAt: string }
export interface PurchaseLineRow { id: string; purchaseId: string; itemId: string | null; freeText: string | null; quantity: number; unit: string; amount: number | null; shoppingListItemId: string | null; unplannedReason: string | null; operationId: string; isDeleted: boolean }

/** 帳目內容；個人帳加密存放，只有本人解得開 */
export interface EntryFields {
  type: EntryType; amount: number | null; date: string; category: string; paymentMethod: string; note: string; source: 'Purchase' | 'Repair' | 'Sell' | 'Manual' | 'Vehicle' | 'Bill'; sourceRefId: string | null;
}
export interface EntryRow extends Partial<EntryFields> { id: string; ownerUserId: string | null; sealed?: string; operationId?: string | null; isDeleted: boolean; createdBy: string | null; createdAt: string; updatedAt: string }
export interface EntryView extends EntryFields { id: string; ownerUserId: string | null; createdBy: string | null; createdAt: string; operationId: string | null }

// ── 採購清單 ─────────────────────────────────────
export interface ShoppingView extends ShoppingRow {
  item: ItemView | null;
  note: string;
}

/** 待買清單：自動加入的同一物品只顯示一筆（不同裝置可能同時加入） */
export function shoppingViews(s: SyncState, memberName: (id: string | null) => string): ShoppingView[] {
  const items = new Map(itemViews(s).map((i) => [i.id, i]));
  const rows = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending' && (!r.itemId || items.has(r.itemId)));
  const seen = new Set<string>();
  const out: ShoppingView[] = [];
  for (const r of rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))) {
    if (r.itemId && r.source === 'Auto') {
      if (seen.has(r.itemId)) continue;
      seen.add(r.itemId);
    }
    const item = r.itemId ? items.get(r.itemId) ?? null : null;
    const note = r.source === 'Auto' && item
      ? `剩 ${formatQuantity(item.stock, item.baseUnit, item.conversions)}・安全存量 ${item.safetyStock ?? 0} ${item.baseUnit}`
      : `${memberName(r.createdBy)}加入`;
    out.push({ ...r, item, note });
  }
  return out.sort((a, b) => (a.source === b.source ? 0 : a.source === 'Auto' ? -1 : 1));
}

/** 該物品是否已有待買項目 */
export function hasPendingShopping(s: SyncState, itemId: string): boolean {
  return liveRows<ShoppingRow>(s, 'shopping').some((r) => r.itemId === itemId && r.status === 'Pending');
}

export function autoShoppingDraft(item: { id: string; name: string; baseUnit: string; safetyStock: number | null }, stockAfter: number) {
  if (item.safetyStock == null || item.safetyStock <= 0 || stockAfter >= item.safetyStock) return null;
  return { itemId: item.id, name: item.name, quantity: suggestedQuantity(stockAfter, item.safetyStock), unit: item.baseUnit, source: 'Auto' as const, status: 'Pending' as const, checked: false };
}

// ── 帳目 ─────────────────────────────────────────
export type Opener = (sealed: string) => EntryFields | null;

/** 可見的帳目：共用帳全部；個人帳只有本人且解得開的 */
export function entryViews(s: SyncState, me: string | null, open: Opener): EntryView[] {
  const out: EntryView[] = [];
  for (const r of liveRows<EntryRow>(s, 'ledgerEntry')) {
    let f: EntryFields | null = null;
    if (r.ownerUserId) {
      if (r.ownerUserId !== me || !r.sealed) continue;
      f = open(r.sealed);
      if (!f) continue;
    } else {
      f = { type: r.type!, amount: r.amount ?? null, date: r.date!, category: r.category!, paymentMethod: r.paymentMethod!, note: r.note ?? '', source: r.source ?? 'Manual', sourceRefId: r.sourceRefId ?? null };
    }
    out.push({ ...f, id: r.id, ownerUserId: r.ownerUserId, createdBy: r.createdBy, createdAt: r.createdAt, operationId: r.operationId ?? null });
  }
  return out.sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
}

export interface MonthSummary {
  expense: number;
  income: number;
  balance: number;
  pending: EntryView[];
  byCategory: Array<{ key: string; name: string; amount: number; color: string; tint: string }>;
}

export function monthSummary(entries: EntryView[], month: string): MonthSummary {
  const list = entries.filter((e) => e.date.startsWith(month));
  const sum = (t: EntryType) => list.filter((e) => e.type === t && e.amount != null).reduce((n, e) => n + (e.amount ?? 0), 0);
  const cats = new Map<string, number>();
  for (const e of list) if (e.type === 'Expense' && e.amount != null) cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount);
  const expense = sum('Expense');
  const income = sum('Income');
  return {
    expense, income, balance: income - expense,
    pending: list.filter((e) => e.amount == null),
    byCategory: [...cats].map(([key, amount]) => ({ ...ledgerCategory(key), key, amount })).sort((a, b) => b.amount - a.amount),
  };
}

/** 所有月份裡金額待補的帳目（首頁待補資料） */
export const pendingAmounts = (entries: EntryView[]) => entries.filter((e) => e.amount == null);

// ── 預算與報表 ───────────────────────────────────
export interface BudgetRow { id: string; month: string; category: string; amount: number; isDeleted: boolean }

export function budgetsFor(s: SyncState, month: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of liveRows<BudgetRow>(s, 'budget')) if (b.month === month) out[b.category] = b.amount;
  return out;
}

export function expenseByCategory(entries: EntryView[], month: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) if (e.type === 'Expense' && e.amount != null && e.date.startsWith(month)) out[e.category] = (out[e.category] ?? 0) + e.amount;
  return out;
}

/** 近 n 個月（含本月）的支出、收入 */
export function monthSeries(entries: EntryView[], month: string, n = 6) {
  return Array.from({ length: n }, (_, i) => {
    const m = shiftMonth(month, i - n + 1);
    const s = monthSummary(entries, m);
    return { month: m, expense: s.expense, income: s.income };
  });
}

/** 前 3 個月各分類平均 */
export function prevAverage(entries: EntryView[], month: string): Record<string, number> {
  const sums: Record<string, number> = {};
  for (let i = 1; i <= 3; i++) for (const [k, v] of Object.entries(expenseByCategory(entries, shiftMonth(month, -i)))) sums[k] = (sums[k] ?? 0) + v;
  return Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v / 3]));
}

/** 某月共用採購裡的非計畫購買 */
export function unplannedFor(s: SyncState, month: string) {
  const purchases = new Map(liveRows<PurchaseRow>(s, 'purchase').filter((p) => p.date.startsWith(month) && !p.ownerUserId).map((p) => [p.id, p]));
  const lines = liveRows<PurchaseLineRow>(s, 'purchaseLine').filter((l) => purchases.has(l.purchaseId) && l.unplannedReason);
  return { count: lines.length, amount: lines.reduce((n, l) => n + (l.amount ?? 0), 0) };
}

/** 每個分類近 3 個月的支出（建議預算用） */
export function categoryHistory(entries: EntryView[], month: string, key: string): number[] {
  return [3, 2, 1].map((i) => expenseByCategory(entries, shiftMonth(month, -i))[key] ?? 0);
}

/**
 * 預算頁每個分類旁的說明（issue 245）：本月已花＋建議值的依據（前 3 個月平均，不含本月）。
 * 避免本月已有支出卻顯示「沒有支出」。
 */
export function budgetRowHint(spentThisMonth: number, suggestion: number): { spent: string | null; ref: string } {
  return {
    spent: spentThisMonth > 0 ? `本月已花 ${formatNtd(spentThisMonth)}` : null,
    ref: suggestion > 0 ? `建議 ${formatNtd(suggestion)}（前 3 個月平均）` : '前 3 個月沒有支出',
  };
}
