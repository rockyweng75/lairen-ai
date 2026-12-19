import { addDays, ledgerCategory, type EntryType, type OpDraft } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { batchViews, itemViews, type BatchRow, type ItemRow, type ItemView, type TxRow } from './data';
import { hasPendingShopping, type EntryView, type ShoppingRow } from '../ledger/data';
import { mutations, type Mutation } from '../../data/mutations';
import { getRow, liveRows, type Row, type SyncState } from '../../data/sync';

/**
 * 記錄速度（#62）：一步用掉／入庫（連按合併）、一步加採購、採購建議、一次補效期、快速記帳。
 * 全部是純函式：寫入一律回傳 Mutation（由畫面交給 session.mutate），驗證失敗回傳中文訊息。
 */

// ── 1. 一步用掉／入庫（−／＋） ─────────────────────────────

/** 連按合併的時間窗：3 秒內再按同一物品同一方向，合併成同一筆異動 */
export const QUICK_MERGE_MS = 3000;

export type QuickKind = 'use' | 'in';
/** 一串連按（只存在畫面記憶體，不寫入） */
export interface QuickBurst { itemId: string; kind: QuickKind; operationId: string; count: number; at: number }

export interface QuickResult {
  mutation: Mutation & { txId: string };
  burst: QuickBurst;
  /** 這串連按累計的數量（基本單位） */
  count: number;
  /** 這次之後的庫存（基本單位） */
  stockAfter: number;
  /** 用到 0（含以下）且清單上還沒有：Toast 才顯示「加進採購清單」 */
  offerShopping: boolean;
}

/** 這串連按還能不能接著合併：同一物品、同一方向、3 秒內，而且上一筆還在（沒被復原、沒被別台刪掉） */
export function canMerge(s: SyncState, item: { id: string }, kind: QuickKind, burst: QuickBurst | null, now: number): burst is QuickBurst {
  if (!burst || burst.itemId !== item.id || burst.kind !== kind || now - burst.at > QUICK_MERGE_MS || now < burst.at) return false;
  return liveRows<TxRow>(s, 'transaction').some((t) => t.operationId === burst.operationId);
}

/** 把某個 operationId 的異動（和它建立的批次）暫時當作不存在，用來重新計算合併後的 FEFO */
function without(s: SyncState, operationId: string): { state: SyncState; txIds: string[]; batchIds: string[] } {
  const txs = liveRows<TxRow>(s, 'transaction').filter((t) => t.operationId === operationId);
  const txIds = txs.map((t) => t.id);
  const batchIds = txs.filter((t) => t.type === 'In').map((t) => t.batchId);
  const hide = (entity: string, ids: string[]): Record<string, Row> => {
    const out = { ...(s.entities[entity] ?? {}) };
    for (const id of ids) if (out[id]) out[id] = { ...out[id], isDeleted: true };
    return out;
  };
  return { state: { entities: { ...s.entities, transaction: hide('transaction', txIds), batch: hide('batch', batchIds) } }, txIds, batchIds };
}

/**
 * 按一下「−」用掉 1 個基本單位（扣最早到期批次，沿用 FEFO）或「＋」入庫 1 個（不填效期，列入效期待補）。
 * 3 秒內連按：刪掉上一筆、改寫成累計數量的一筆（同一 operationId），所以紀錄上只有一筆「用掉 N 瓶」，復原一次撤銷全部。
 * 異動只增不改（docs/sync-design.md §3），合併用「軟刪除＋新增」而不是改數量。
 */
export function quickStep(s: SyncState, item: ItemRow, kind: QuickKind, burst: QuickBurst | null, now: number): QuickResult | string {
  if (item.trackingType !== 'Consumable') return '設備不能用掉或入庫';
  const merge = canMerge(s, item, kind, burst, now);
  const base = merge ? without(s, burst.operationId) : { state: s, txIds: [], batchIds: [] };
  const count = merge ? burst.count + 1 : 1;
  const stockBefore = batchViews(base.state, item.id).reduce((n, b) => n + b.remaining, 0);
  if (kind === 'use' && stockBefore <= 0) return `「${item.name}」已經沒有庫存`;
  if (kind === 'use' && count > stockBefore + 1e-9) return `「${item.name}」只剩 ${round(stockBefore)} ${item.baseUnit}`;
  const m = mutations.transaction(base.state, item, {
    type: kind === 'use' ? 'Use' : 'In', quantity: count, unit: item.baseUnit, reason: kind === 'use' ? '快速用掉' : '快速入庫',
    ...(merge ? { operationId: burst.operationId } : {}),
  });
  if (typeof m === 'string') return m;
  const operationId = merge ? burst.operationId : m.txId;
  const ops: OpDraft[] = [
    ...base.txIds.map((id): OpDraft => ({ entity: 'transaction', entityId: id, kind: 'delete' })),
    ...base.batchIds.map((id): OpDraft => ({ entity: 'batch', entityId: id, kind: 'delete' })),
    ...m.ops,
  ];
  const stockAfter = round(kind === 'use' ? stockBefore - count : stockBefore + count);
  const verb = kind === 'use' ? '用掉' : '入庫';
  return {
    mutation: { label: `${verb}「${item.name}」${count} ${item.baseUnit}`, ops, txId: m.txId },
    burst: { itemId: item.id, kind, operationId, count, at: now },
    count,
    stockAfter,
    offerShopping: kind === 'use' && shouldOfferShopping(s, item, stockAfter, ops),
  };
}

/** 用到 0 的提示條件：庫存 ≤ 0、清單上沒有待買、這次也沒有自動加入（低於安全存量會自動加） */
export function shouldOfferShopping(s: SyncState, item: { id: string }, stockAfter: number, ops: OpDraft[] = []): boolean {
  return stockAfter <= 1e-9 && !hasPendingShopping(s, item.id) && !ops.some((o) => o.entity === 'shopping' && o.kind === 'create');
}

/** Toast 文字：「已用掉 2 瓶鮮奶，剩 1 瓶」／「已入庫 1 瓶鮮奶，共 3 瓶」 */
export function quickMessage(item: { name: string; baseUnit: string }, r: Pick<QuickResult, 'count' | 'stockAfter' | 'burst'>): string {
  const u = item.baseUnit;
  return r.burst.kind === 'use'
    ? `已用掉 ${r.count} ${u}${item.name}，${r.stockAfter > 0 ? `剩 ${r.stockAfter} ${u}` : '用完了'}`
    : `已入庫 ${r.count} ${u}${item.name}，共 ${r.stockAfter} ${u}`;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

// ── 3. 加採購一步 ─────────────────────────────────────────

/** 物品直接加進採購清單：數量與單位沿用上次買進；已在清單上回傳「已在採購清單」 */
export function addItemToShopping(s: SyncState, item: Pick<ItemRow, 'id' | 'name' | 'baseUnit'>): (Mutation & { id: string }) | string {
  if (hasPendingShopping(s, item.id)) return `「${item.name}」已在採購清單`;
  const lastIn = liveRows<TxRow>(s, 'transaction').filter((x) => x.itemId === item.id && x.type === 'In' && x.inputQuantity > 0).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  const m = mutations.addShopping({ itemId: item.id, name: item.name, quantity: lastIn?.inputQuantity ?? 1, unit: lastIn?.inputUnit ?? item.baseUnit });
  return { ...m, id: m.ids!.id };
}

export interface ShoppingSuggestion { item: ItemView; kind: 'low' | 'frequent'; label: string }
export const SUGGESTION_LIMIT = 8;
export const FREQUENT_DAYS = 60;

/**
 * 採購清單輸入框上方的建議（只在本機計算）：
 * - 快用完：耗材低於安全存量，且不在清單上
 * - 常買：近 60 天購買 ≥ 2 次（同一次採購算一次），且不在清單上
 * 快用完排前面；最多 8 個。
 */
export function shoppingSuggestions(s: SyncState, today: string, limit = SUGGESTION_LIMIT): ShoppingSuggestion[] {
  const items = itemViews(s).filter((i) => i.trackingType === 'Consumable');
  const pending = new Set(liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending' && r.itemId).map((r) => r.itemId!));
  const out: ShoppingSuggestion[] = items.filter((i) => i.low && !pending.has(i.id)).map((item) => ({ item, kind: 'low' as const, label: `快用完：${item.name}` }));
  const from = addDays(today, -FREQUENT_DAYS);
  const purchases = new Map(liveRows<{ id: string; date: string }>(s, 'purchase').map((p) => [p.id, p.date]));
  const times = new Map<string, Set<string>>();
  for (const l of liveRows<{ purchaseId: string; itemId: string | null }>(s, 'purchaseLine')) {
    const d = purchases.get(l.purchaseId);
    if (!l.itemId || !d || d < from || d > today) continue;
    if (!times.has(l.itemId)) times.set(l.itemId, new Set());
    times.get(l.itemId)!.add(l.purchaseId);
  }
  const taken = new Set(out.map((x) => x.item.id));
  const frequent = items
    .filter((i) => (times.get(i.id)?.size ?? 0) >= 2 && !pending.has(i.id) && !taken.has(i.id))
    .sort((a, b) => times.get(b.id)!.size - times.get(a.id)!.size || a.name.localeCompare(b.name, 'zh-Hant'))
    .map((item) => ({ item, kind: 'frequent' as const, label: `常買：${item.name}` }));
  return [...out, ...frequent].slice(0, limit);
}

// ── 4. 一次補效期 ──────────────────────────────────────────

export const EXPIRY_QUICK_DAYS = [3, 7, 14] as const;

/**
 * 一次補多筆效期：同一個 Mutation、同一個 operationId（記在 expiryOperationId，不動批次原本的 operationId，
 * 以免影響採購整筆撤銷）。回傳 revert 供 Toast「復原」一次還原全部。
 */
export function fillExpiries(s: SyncState, list: Array<{ batchId: string; date: string }>): (Mutation & { operationId: string; revert: Mutation }) | string {
  if (!list.length) return '沒有要補的效期';
  const operationId = Crypto.randomUUID();
  const ops: OpDraft[] = [];
  const back: OpDraft[] = [];
  const turnedOn = new Set<string>();
  for (const { batchId, date } of list) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return '請輸入正確的日期，例如 2027-06-01';
    const b = getRow<BatchRow & { expiryOperationId?: string | null }>(s, 'batch', batchId);
    if (!b) return '有批次已被刪除或用完，請重新開啟';
    ops.push({ entity: 'batch', entityId: batchId, kind: 'patch', fields: { expiryDate: date, expirySource: 'Manual', expiryOperationId: operationId } });
    back.push({ entity: 'batch', entityId: batchId, kind: 'patch', fields: { expiryDate: b.expiryDate, expirySource: b.expirySource, expiryOperationId: b.expiryOperationId ?? null } });
    const item = getRow<ItemRow>(s, 'item', b.itemId);
    if (item && !item.trackExpiry && !turnedOn.has(item.id)) {
      turnedOn.add(item.id);
      ops.push({ entity: 'item', entityId: item.id, kind: 'patch', fields: { trackExpiry: true } });
      back.push({ entity: 'item', entityId: item.id, kind: 'patch', fields: { trackExpiry: false } });
    }
  }
  return { label: `補效期 ${list.length} 筆`, ops, operationId, revert: { label: '復原效期', ops: back } };
}

// ── 5. 今天頁「用掉」：常用品項 ─────────────────────────────

/** 近 30 天用掉次數最多的耗材（同一次操作算一次），只列還有庫存的；最多 8 個 */
export function frequentUsed(s: SyncState, today: string, limit = 8): ItemView[] {
  const from = addDays(today, -30);
  const count = new Map<string, Set<string>>();
  for (const t of liveRows<TxRow>(s, 'transaction')) {
    if (t.type !== 'Use') continue;
    const day = t.occurredOn ?? t.createdAt.slice(0, 10);
    if (day < from || day > today) continue;
    if (!count.has(t.itemId)) count.set(t.itemId, new Set());
    count.get(t.itemId)!.add(t.operationId ?? t.id);
  }
  return itemViews(s)
    .filter((i) => i.trackingType === 'Consumable' && i.stock > 0 && count.has(i.id))
    .sort((a, b) => count.get(b.id)!.size - count.get(a.id)!.size || a.name.localeCompare(b.name, 'zh-Hant'))
    .slice(0, limit);
}

// ── 2. 快速記帳 ────────────────────────────────────────────

/** 記住上次（只存在這台裝置：不同步、不寫變更紀錄） */
export const LAST_ENTRY_KEY = 'ui.lastEntry';
export interface LastEntry { type: EntryType; category: string; paymentMethod: string; personal: boolean }
export const DEFAULT_LAST_ENTRY: LastEntry = { type: 'Expense', category: 'dining', paymentMethod: 'MobilePay', personal: false };
const PAYMENTS = ['Cash', 'CreditCard', 'Bank', 'MobilePay', 'Other'];

/** 讀回來的值可能是舊版或被改壞：不合法的欄位退回預設 */
export function sanitizeLastEntry(raw: unknown): LastEntry {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<LastEntry>;
  const type: EntryType = r.type === 'Income' ? 'Income' : 'Expense';
  const cat = typeof r.category === 'string' ? ledgerCategory(r.category, type) : null;
  return {
    type,
    category: cat && cat.key === r.category && cat.type === type ? r.category! : type === 'Income' ? 'salary' : DEFAULT_LAST_ENTRY.category,
    paymentMethod: typeof r.paymentMethod === 'string' && PAYMENTS.includes(r.paymentMethod) ? r.paymentMethod : DEFAULT_LAST_ENTRY.paymentMethod,
    personal: r.personal === true,
  };
}

/** 裝置儲存介面（persist 或測試用記憶體） */
export interface DeviceStore { read<T>(key: string): Promise<T | null>; write(key: string, value: unknown): Promise<void> }
export const loadLastEntry = async (store: DeviceStore) => sanitizeLastEntry(await store.read<LastEntry>(LAST_ENTRY_KEY).catch(() => null));
export const saveLastEntry = (store: DeviceStore, v: LastEntry) => store.write(LAST_ENTRY_KEY, sanitizeLastEntry(v)).catch(() => undefined);

export interface RecentEntry { type: EntryType; note: string; amount: number; category: string; label: string }

/** 最近 5 筆（說明＋金額＋分類），相同內容只列一次；待補金額不列 */
export function recentEntries(entries: EntryView[], limit = 5): RecentEntry[] {
  const seen = new Set<string>();
  const out: RecentEntry[] = [];
  for (const e of [...entries].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))) {
    if (e.amount == null || !(e.amount > 0)) continue;
    const key = `${e.type}|${e.note.trim()}|${e.amount}|${e.category}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: e.type, note: e.note.trim(), amount: e.amount, category: e.category, label: `${e.note.trim() || ledgerCategory(e.category, e.type).name} ${e.amount.toLocaleString('en-US')}` });
    if (out.length >= limit) break;
  }
  return out;
}

/** 自訂數字鍵：0–9 加在後面、⌫ 刪最後一位；不允許開頭 0，最多 8 位 */
export function applyAmountKey(amount: string, key: string): string {
  if (key === '⌫') return amount.slice(0, -1);
  if (!/^\d$/.test(key)) return amount;
  if (amount === '' && key === '0') return amount;
  if (amount.length >= 8) return amount;
  return amount + key;
}
