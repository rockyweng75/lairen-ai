import { addDays, depthOf, fefoOrder, isLowStock, MAX_LOCATION_DEPTH, missingDocuments, todayTaipei, type LocationNode } from '@home/shared';
import { liveRows, Row, SyncState } from './sync';

// ── 同步資料列型別（與後端欄位一致） ─────────────────────
export interface LocationRow { id: string; name: string; parentId: string | null; sortOrder: number; isDeleted: boolean; updatedAt: string; createdAt: string }
export interface ItemRow {
  id: string; name: string; trackingType: 'Consumable' | 'Asset'; baseUnit: string; conversions: Array<{ unitName: string; factorToBase: number }>;
  safetyStock: number | null; trackExpiry: boolean; defaultLocationId: string | null; tags: string[]; note: string | null;
  /** 自己挑的品項圖示（null＝依名稱自動配對） */
  icon?: string | null;
  /** 從首次設定範本建立時的範本 key（發票配對用範本關鍵字） */
  templateKey?: string | null;
  isDeleted: boolean; updatedAt: string; createdAt: string;
}
export interface BatchRow { id: string; itemId: string; locationId: string | null; expiryDate: string | null; expirySource: 'Manual' | 'AiOcr' | null; isDeleted: boolean; createdAt: string; updatedAt: string }
export interface TxRow {
  id: string; itemId: string; batchId: string; type: 'In' | 'Use' | 'Discard' | 'Adjust'; quantityBase: number; inputQuantity: number; inputUnit: string;
  reason: string | null; sourceMessageId: string | null; assetEventId: string | null; operationId: string | null; createdBy: string | null;
  /** 實際發生日（用完補登可選過去的日期；沒有時以建立時間為準） */
  occurredOn?: string | null;
  isDeleted: boolean; createdAt: string; updatedAt: string;
}
export interface AssetRow { id: string; itemId: string; locationId: string | null; serialNumber: string | null; purchaseDate: string | null; warrantyUntil: string | null; status: 'InUse' | 'Repairing' | 'Disposed' | 'Sold'; isDeleted: boolean; updatedAt: string; createdAt: string; /** 保固「不再提醒」 */ warrantyReminderOff?: boolean; /** 功率（W，選填；電費試算 #65） */ powerW?: number | null }
export interface ScheduleRow { id: string; assetId: string; type: string; title: string; intervalDays: number; lastDoneAt: string | null; nextDueAt: string; isDeleted: boolean }
export interface DocumentRow { id: string; assetId: string; type: string; photo: string; mimeType: string; takenAt: string; isDeleted: boolean; createdAt: string }
export interface AssetEventRow { id: string; assetId: string; type: string; eventDate: string; description: string; cost: number | null; isDeleted: boolean; createdAt: string }

export interface ItemView extends ItemRow {
  stock: number;
  low: boolean;
  asset: AssetRow | null;
  missingDocs: string[];
  nextDueAt: string | null;
}

export interface BatchView extends BatchRow { remaining: number }

// ── 查詢（全部由同步快照計算，離線可用） ────────────────────

export function remainingByBatch(s: SyncState): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of liveRows<TxRow>(s, 'transaction')) m.set(t.batchId, (m.get(t.batchId) ?? 0) + t.quantityBase);
  return m;
}

export function itemViews(s: SyncState): ItemView[] {
  const stock = new Map<string, number>();
  for (const t of liveRows<TxRow>(s, 'transaction')) stock.set(t.itemId, (stock.get(t.itemId) ?? 0) + t.quantityBase);
  const assets = liveRows<AssetRow>(s, 'asset');
  const docs = liveRows<DocumentRow>(s, 'document');
  const scheds = liveRows<ScheduleRow>(s, 'schedule');
  return liveRows<ItemRow & Row>(s, 'item')
    .map((i) => {
      const asset = assets.find((a) => a.itemId === i.id) ?? null;
      const qty = Math.round((stock.get(i.id) ?? 0) * 1000) / 1000;
      return {
        ...(i as ItemRow),
        stock: qty,
        low: i.trackingType === 'Consumable' && isLowStock(qty, i.safetyStock),
        asset,
        missingDocs: asset ? missingDocuments(docs.filter((d) => d.assetId === asset.id).map((d) => d.type)) : [],
        nextDueAt: asset ? scheds.filter((x) => x.assetId === asset.id).map((x) => x.nextDueAt).sort()[0] ?? null : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

export function batchViews(s: SyncState, itemId: string): BatchView[] {
  const rem = remainingByBatch(s);
  return fefoOrder(
    liveRows<BatchRow>(s, 'batch')
      .filter((b) => b.itemId === itemId)
      .map((b) => ({ ...b, remaining: Math.round((rem.get(b.id) ?? 0) * 1000) / 1000 }))
      .filter((b) => b.remaining > 0),
  );
}

export function transactionsOf(s: SyncState, itemId: string): TxRow[] {
  return liveRows<TxRow>(s, 'transaction')
    .filter((t) => t.itemId === itemId && (t.inputQuantity !== 0 || t.type === 'In'))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * 位置清單。不同裝置同時搬移可能合併出循環或超過 4 層（沒有伺服器可擋），
 * 這裡把違規的節點暫時放回最上層並標記 conflict，介面提示使用者重新整理。
 */
export function locationNodes(s: SyncState): (LocationRow & LocationNode & { conflict?: boolean })[] {
  const rows = liveRows<LocationRow>(s, 'location').sort((a, b) => a.sortOrder - b.sortOrder || (a.createdAt < b.createdAt ? -1 : 1));
  const ids = new Set(rows.map((r) => r.id));
  const out = rows.map((r) => ({ ...r, parentId: r.parentId && ids.has(r.parentId) ? r.parentId : null }));
  return out.map((r) => {
    const d = depthOf(out, r.id);
    return d === Infinity || d > MAX_LOCATION_DEPTH ? { ...r, parentId: null, conflict: true } : r;
  });
}

/** 每個位置的物品數（有剩餘量的批次所屬品項＋設備） */
export function locationItemCounts(s: SyncState): Map<string, number> {
  const rem = remainingByBatch(s);
  const sets = new Map<string, Set<string>>();
  const add = (loc: string | null, key: string) => {
    if (!loc) return;
    (sets.get(loc) ?? sets.set(loc, new Set()).get(loc)!).add(key);
  };
  const liveItems = new Set(liveRows<ItemRow>(s, 'item').map((i) => i.id));
  for (const b of liveRows<BatchRow>(s, 'batch')) if ((rem.get(b.id) ?? 0) > 0 && liveItems.has(b.itemId)) add(b.locationId, b.itemId);
  for (const a of liveRows<AssetRow>(s, 'asset')) if (liveItems.has(a.itemId)) add(a.locationId, `asset:${a.id}`);
  return new Map([...sets].map(([k, v]) => [k, v.size]));
}

/** 同時用掉造成的負庫存（合併後才發現），提示盤點 */
export function stockIssues(s: SyncState): Array<{ item: ItemView; batchId: string; shortage: number }> {
  const rem = remainingByBatch(s);
  const items = new Map(itemViews(s).map((i) => [i.id, i]));
  return liveRows<BatchRow>(s, 'batch')
    .filter((b) => (rem.get(b.id) ?? 0) < -1e-9 && items.has(b.itemId))
    .map((b) => ({ item: items.get(b.itemId)!, batchId: b.id, shortage: -Math.round((rem.get(b.id) ?? 0) * 1000) / 1000 }));
}

export interface HomeSummary {
  stockIssues: ReturnType<typeof stockIssues>;
  low: ItemView[];
  expiryMissing: Array<{ batch: BatchView; item: ItemView }>;
  expiringSoon: Array<{ batch: BatchView; item: ItemView; days: number }>;
  maintenanceDue: ItemView[];
  missingDocs: ItemView[];
}

export function homeSummary(s: SyncState, today = todayTaipei()): HomeSummary {
  const items = itemViews(s);
  const byId = new Map(items.map((i) => [i.id, i]));
  const rem = remainingByBatch(s);
  const batches = liveRows<BatchRow>(s, 'batch')
    .map((b) => ({ ...b, remaining: rem.get(b.id) ?? 0 }))
    .filter((b) => b.remaining > 0 && byId.has(b.itemId));
  const soonLimit = addDays(today, 14);
  return {
    stockIssues: stockIssues(s),
    low: items.filter((i) => i.low),
    expiryMissing: batches.filter((b) => byId.get(b.itemId)!.trackExpiry && !b.expiryDate).map((batch) => ({ batch, item: byId.get(batch.itemId)! })),
    expiringSoon: batches
      .filter((b) => b.expiryDate && b.expiryDate <= soonLimit)
      .map((batch) => ({ batch, item: byId.get(batch.itemId)!, days: Math.round((Date.parse(batch.expiryDate!) - Date.parse(today)) / 86400000) }))
      .sort((a, b) => a.days - b.days),
    maintenanceDue: items.filter((i) => i.nextDueAt && i.nextDueAt <= addDays(today, 7) && i.asset?.status !== 'Disposed'),
    missingDocs: items.filter((i) => i.trackingType === 'Asset' && i.missingDocs.length > 0 && i.asset?.status === 'InUse'),
  };
}
