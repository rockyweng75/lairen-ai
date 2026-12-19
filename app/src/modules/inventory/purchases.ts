import { locationPath, toBase } from '@home/shared';
import { itemViews, locationNodes, remainingByBatch, type AssetRow, type BatchRow, type TxRow } from './data';
import type { EntryRow, PurchaseLineRow, PurchaseRow, ShoppingRow } from '../ledger/data';
import { getRow, liveRows, type SyncState } from '../../data/sync';

/** 採購來源：發票、收據照片、補登、採購清單、助手 */
export type PurchaseSource = 'Invoice' | 'Receipt' | 'Manual' | 'Shopping' | 'Assistant';
export const SOURCE_LABEL: Record<PurchaseSource, string> = { Invoice: '電子發票', Receipt: '收據照片', Manual: '補登', Shopping: '採購清單', Assistant: '助手' };
/** 清單上的短標籤 */
export const SOURCE_SHORT: Record<PurchaseSource, string> = { Invoice: '發票', Receipt: '收據照片', Manual: '補登', Shopping: '採購清單', Assistant: '助手' };

type Named = (id: string | null) => string | null;
type PRow = PurchaseRow & { source?: PurchaseSource; createdBy: string | null };
type LRow = PurchaseLineRow & { sourceName?: string | null; noStock?: boolean; sourceMessageId?: string | null; expiryDate?: string | null; createdAt?: string };
interface InvoiceRow { id: string; number: string; operationId?: string }

const round = (n: number) => Math.round(n * 1000) / 1000;

/** 來源：有寫就用；舊資料依同一次動作的其他資料推算 */
export function purchaseSource(s: SyncState, p: PRow, lines?: LRow[]): PurchaseSource {
  if (p.source) return p.source;
  const op = p.operationId;
  if (op && liveRows<InvoiceRow>(s, 'invoice').some((i) => i.operationId === op)) return 'Invoice';
  const ls = lines ?? liveRows<LRow>(s, 'purchaseLine').filter((l) => l.purchaseId === p.id);
  if (ls.some((l) => l.sourceMessageId)) return 'Assistant';
  if (op && liveRows<ShoppingRow & { boughtBy?: string | null }>(s, 'shopping').some((r) => r.boughtBy === op)) return 'Shopping';
  return 'Manual';
}

export interface PurchaseView {
  id: string;
  operationId: string;
  date: string;
  store: string;
  /** null＝待補金額（個人帳金額另存在加密帳目，不算待補） */
  total: number | null;
  pendingAmount: boolean;
  personal: boolean;
  lineCount: number;
  stocked: number;
  assets: number;
  ledgerOnly: number;
  /** 只記帳且還沒說「以後不要問」 */
  unmapped: number;
  source: PurchaseSource;
  invoiceNumber: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  /** 搜尋用：品項名稱與發票上的原始品名 */
  names: string[];
}

function linesByPurchase(s: SyncState): Map<string, LRow[]> {
  const m = new Map<string, LRow[]>();
  for (const l of liveRows<LRow>(s, 'purchaseLine')) (m.get(l.purchaseId) ?? m.set(l.purchaseId, []).get(l.purchaseId)!).push(l);
  return m;
}

/** 採購紀錄清單（新到舊） */
export function purchaseViews(s: SyncState, name: Named): PurchaseView[] {
  const items = new Map(liveRows<{ id: string; name: string; trackingType: string }>(s, 'item').map((i) => [i.id, i]));
  const invoices = new Map(liveRows<InvoiceRow>(s, 'invoice').filter((i) => i.operationId).map((i) => [i.operationId!, i.number]));
  const byP = linesByPurchase(s);
  return liveRows<PRow>(s, 'purchase')
    .map((p) => {
      const ls = byP.get(p.id) ?? [];
      const kind = (l: LRow) => (l.itemId ? items.get(l.itemId)?.trackingType ?? null : null);
      return {
        id: p.id, operationId: p.operationId, date: p.date, store: p.store, total: p.total, pendingAmount: !p.ownerUserId && p.total == null, personal: !!p.ownerUserId,
        lineCount: ls.length,
        stocked: ls.filter((l) => kind(l) === 'Consumable').length,
        assets: ls.filter((l) => kind(l) === 'Asset').length,
        ledgerOnly: ls.filter((l) => !l.itemId).length,
        unmapped: ls.filter((l) => !l.itemId && !l.noStock).length,
        source: purchaseSource(s, p, ls),
        invoiceNumber: invoices.get(p.operationId) ?? null,
        createdBy: p.createdBy, createdByName: name(p.createdBy), createdAt: p.createdAt,
        names: ls.flatMap((l) => [l.itemId ? items.get(l.itemId)?.name : null, l.freeText, l.sourceName].filter((x): x is string => !!x)),
      };
    })
    .sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
}

export type PurchaseFilter = 'all' | 'invoice' | 'pending' | 'unmapped';

/** 搜尋（商店、品項、發票號碼）與篩選 */
export function filterPurchases(list: PurchaseView[], q: string, f: PurchaseFilter): PurchaseView[] {
  const term = q.trim().toLowerCase().replace(/-/g, '');
  return list.filter((p) => {
    if (f === 'invoice' && p.source !== 'Invoice') return false;
    if (f === 'pending' && !p.pendingAmount) return false;
    if (f === 'unmapped' && !p.unmapped) return false;
    if (!term) return true;
    return p.store.toLowerCase().includes(term) || (p.invoiceNumber ?? '').toLowerCase().replace(/-/g, '').includes(term) || p.names.some((n) => n.toLowerCase().includes(term));
  });
}

/** 依月分組，附月總額（待補金額不計） */
export function groupPurchasesByMonth(list: PurchaseView[]): Array<{ month: string; rows: PurchaseView[]; total: number }> {
  const out: Array<{ month: string; rows: PurchaseView[]; total: number }> = [];
  for (const p of list) {
    const m = p.date.slice(0, 7);
    if (out[out.length - 1]?.month !== m) out.push({ month: m, rows: [], total: 0 });
    const g = out[out.length - 1];
    g.rows.push(p);
    g.total += p.total ?? 0;
  }
  return out;
}

export interface PurchaseLineResult {
  id: string;
  kind: 'consumable' | 'asset' | 'ledger';
  itemId: string | null;
  name: string;
  sourceName: string | null;
  quantity: number;
  unit: string;
  amount: number | null;
  /** 耗材：這次入庫的結果；入庫已被撤銷時為 null */
  stock: null | {
    quantityBase: number;
    baseUnit: string;
    location: string;
    /** 入庫前＝目前庫存扣掉這次數量（推算，依目前庫存） */
    before: number;
    after: number;
    expiryDate: string | null;
    trackExpiry: boolean;
    expiryMissing: boolean;
    /** 這次買的已經用掉多少（撤銷前提示） */
    usedSince: number;
  };
  shoppingDone: boolean;
  /** 設備：這次新增的設備 */
  asset: null | { count: number; warrantyUntil: string | null; assetItemId: string };
  /** 只記帳：已說「以後不要問」 */
  noStock: boolean;
}

export interface PurchaseDetail {
  id: string;
  operationId: string;
  store: string;
  total: number | null;
  pendingAmount: boolean;
  personal: boolean;
  ownerUserId: string | null;
  date: string;
  createdAt: string;
  invoiceNumber: string | null;
  paymentMethod: string;
  ledgerEntryId: string | null;
  /** 共用帳的分類；個人帳加密看不到時為 null */
  category: string | null;
  source: PurchaseSource;
  createdBy: string | null;
  createdByName: string | null;
  lines: PurchaseLineResult[];
  counts: { stocked: number; assets: number; ledgerOnly: number };
}

/** 這次採購：抬頭＋每行入庫結果（全部由快照計算） */
export function purchaseDetail(s: SyncState, id: string, name: Named): PurchaseDetail | null {
  const p = getRow<PRow>(s, 'purchase', id);
  if (!p) return null;
  const op = p.operationId;
  const ls = liveRows<LRow>(s, 'purchaseLine').filter((l) => l.purchaseId === p.id).sort((a, b) => ((a.createdAt ?? '') < (b.createdAt ?? '') ? -1 : 1));
  const items = new Map(itemViews(s).map((i) => [i.id, i]));
  const nodes = locationNodes(s);
  const rem = remainingByBatch(s);
  const ins = liveRows<TxRow>(s, 'transaction').filter((t) => t.operationId === op && t.type === 'In');
  const used = new Set<string>();
  const assets = liveRows<AssetRow & { operationId?: string }>(s, 'asset').filter((a) => a.operationId === op);
  const shopping = liveRows<ShoppingRow & { boughtBy?: string | null }>(s, 'shopping').filter((r) => r.boughtBy === op);
  const entry = getRow<EntryRow>(s, 'ledgerEntry', p.ledgerEntryId);
  const lines: PurchaseLineResult[] = ls.map((l) => {
    const item = l.itemId ? items.get(l.itemId) : undefined;
    const base = {
      id: l.id, itemId: l.itemId, name: item?.name ?? l.freeText ?? '品項', sourceName: l.sourceName ?? null, quantity: l.quantity, unit: l.unit, amount: l.amount,
      shoppingDone: shopping.some((r) => r.id === l.shoppingListItemId || (!!l.itemId && r.itemId === l.itemId)), noStock: !!l.noStock, stock: null, asset: null,
    };
    if (item?.trackingType === 'Consumable') {
      const tx = ins.find((t) => t.itemId === item.id && !used.has(t.id));
      if (!tx) return { ...base, kind: 'consumable' as const };
      used.add(tx.id);
      const batch = getRow<BatchRow>(s, 'batch', tx.batchId);
      return {
        ...base, kind: 'consumable' as const,
        stock: {
          quantityBase: round(tx.quantityBase), baseUnit: item.baseUnit, location: locationPath(nodes, batch?.locationId ?? null), before: round(Math.max(0, item.stock - tx.quantityBase)), after: item.stock,
          expiryDate: batch?.expiryDate ?? null, trackExpiry: item.trackExpiry, expiryMissing: item.trackExpiry && !batch?.expiryDate,
          usedSince: round(Math.max(0, tx.quantityBase - (rem.get(tx.batchId) ?? 0))),
        },
      };
    }
    if (item?.trackingType === 'Asset') {
      const mine = assets.filter((a) => a.itemId === item.id);
      return { ...base, kind: 'asset' as const, asset: mine.length ? { count: mine.length, warrantyUntil: mine[0].warrantyUntil, assetItemId: item.id } : null };
    }
    return { ...base, kind: 'ledger' as const };
  });
  return {
    id: p.id, operationId: op, store: p.store, total: p.total, pendingAmount: !p.ownerUserId && p.total == null, personal: !!p.ownerUserId, ownerUserId: p.ownerUserId,
    date: p.date, createdAt: p.createdAt, invoiceNumber: liveRows<InvoiceRow>(s, 'invoice').find((i) => i.operationId === op)?.number ?? null,
    paymentMethod: p.paymentMethod, ledgerEntryId: entry ? entry.id : null, category: entry && !entry.ownerUserId ? entry.category ?? null : null,
    source: purchaseSource(s, p, ls), createdBy: p.createdBy, createdByName: name(p.createdBy), lines,
    counts: { stocked: lines.filter((l) => l.kind === 'consumable' && l.stock).length, assets: lines.reduce((n, l) => n + (l.asset?.count ?? 0), 0), ledgerOnly: lines.filter((l) => l.kind === 'ledger').length },
  };
}

/** 由 operationId 找採購（入庫異動、帳目都帶這次的 operationId） */
export function purchaseIdByOperation(s: SyncState, operationId: string | null | undefined): string | null {
  if (!operationId) return null;
  return liveRows<PRow>(s, 'purchase').find((p) => p.operationId === operationId)?.id ?? null;
}

export interface ItemPurchase {
  purchaseId: string;
  date: string;
  store: string;
  quantity: number;
  unit: string;
  baseQty: number | null;
  amount: number | null;
  /** 每基本單位價格 */
  unitPrice: number | null;
}

export interface ItemPurchaseHistory {
  entries: ItemPurchase[];
  /** 近 6 次有金額的每單位價格（舊到新，給長條圖） */
  recent: number[];
  latest: number | null;
  /** 這次比之前平均：負數＝便宜（比例，例 -0.08） */
  vsAverage: number | null;
  stores: Array<{ store: string; min: number; count: number }>;
  /** 購買間隔推估：≥2 次才有 */
  interval: { days: number; count: number } | null;
}

/** 物品的購買紀錄：單價走勢、各店最低價、多久買一次（推估） */
export function itemPurchaseHistory(s: SyncState, itemId: string): ItemPurchaseHistory {
  const item = getRow<{ id: string; baseUnit: string; conversions: Array<{ unitName: string; factorToBase: number }> }>(s, 'item', itemId);
  const purchases = new Map(liveRows<PRow>(s, 'purchase').map((p) => [p.id, p]));
  const entries: ItemPurchase[] = [];
  for (const l of liveRows<LRow>(s, 'purchaseLine')) {
    const p = purchases.get(l.purchaseId);
    if (!p || l.itemId !== itemId) continue;
    const baseQty = item ? toBase(l.quantity, item.baseUnit, item.conversions ?? [], l.unit) : null;
    const unitPrice = l.amount != null && baseQty ? Math.round((l.amount / baseQty) * 10) / 10 : null;
    entries.push({ purchaseId: p.id, date: p.date, store: p.store, quantity: l.quantity, unit: l.unit, baseQty, amount: l.amount, unitPrice });
  }
  entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const priced = entries.filter((e) => e.unitPrice != null);
  const recent = priced.slice(0, 6).map((e) => e.unitPrice!).reverse();
  const latest = priced[0]?.unitPrice ?? null;
  const prev = priced.slice(1);
  const avg = prev.length ? prev.reduce((n, e) => n + e.unitPrice!, 0) / prev.length : null;
  const stores = new Map<string, { store: string; min: number; count: number }>();
  for (const e of priced) {
    const k = e.store || '未填商店';
    const cur = stores.get(k);
    if (!cur) stores.set(k, { store: k, min: e.unitPrice!, count: 1 });
    else { cur.min = Math.min(cur.min, e.unitPrice!); cur.count++; }
  }
  const dates = [...new Set(entries.map((e) => e.date))].sort();
  let interval: ItemPurchaseHistory['interval'] = null;
  if (dates.length >= 2) {
    const used = dates.slice(-6);
    const span = (Date.parse(used[used.length - 1]) - Date.parse(used[0])) / 86400000;
    interval = { days: Math.max(1, Math.round(span / (used.length - 1))), count: used.length };
  }
  return {
    entries, recent, latest, vsAverage: latest != null && avg ? Math.round(((latest - avg) / avg) * 100) / 100 : null,
    stores: [...stores.values()].sort((a, b) => a.min - b.min), interval,
  };
}

