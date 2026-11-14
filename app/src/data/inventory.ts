import {
  addDays, allocateUse, depthOf, fefoOrder, isLowStock, missingDocuments, todayTaipei, toBase, type LocationNode,
} from '@home/shared';
import * as Crypto from 'expo-crypto';
import { getRow, liveRows, Row, SyncState, upsertRows } from './sync';

// ── 同步資料列型別（與後端欄位一致） ─────────────────────
export interface LocationRow { id: string; name: string; parentId: string | null; sortOrder: number; isDeleted: boolean; updatedAt: string; createdAt: string }
export interface ItemRow {
  id: string; name: string; trackingType: 'Consumable' | 'Asset'; baseUnit: string; conversions: Array<{ unitName: string; factorToBase: number }>;
  safetyStock: number | null; trackExpiry: boolean; defaultLocationId: string | null; tags: string[]; note: string | null;
  isDeleted: boolean; updatedAt: string; createdAt: string;
}
export interface BatchRow { id: string; itemId: string; locationId: string | null; expiryDate: string | null; expirySource: 'Manual' | 'AiOcr' | null; isDeleted: boolean; createdAt: string; updatedAt: string }
export interface TxRow {
  id: string; itemId: string; batchId: string; type: 'In' | 'Use' | 'Discard' | 'Adjust'; quantityBase: number; inputQuantity: number; inputUnit: string;
  reason: string | null; sourceMessageId: string | null; assetEventId: string | null; operationId: string | null; createdBy: string | null;
  isDeleted: boolean; createdAt: string; updatedAt: string; _op?: string;
}
export interface AssetRow { id: string; itemId: string; locationId: string | null; serialNumber: string | null; purchaseDate: string | null; warrantyUntil: string | null; status: 'InUse' | 'Repairing' | 'Disposed' | 'Sold'; isDeleted: boolean; updatedAt: string; createdAt: string }
export interface ScheduleRow { id: string; assetId: string; type: string; title: string; intervalDays: number; lastDoneAt: string | null; nextDueAt: string; isDeleted: boolean }
export interface DocumentRow { id: string; assetId: string; type: string; isDeleted: boolean }
export interface AssetEventRow { id: string; assetId: string; type: string; eventDate: string; description: string; cost: number | null; isDeleted: boolean; createdAt: string }

export interface ItemView extends ItemRow {
  stock: number;
  low: boolean;
  asset: AssetRow | null;
  missingDocs: string[];
  nextDueAt: string | null;
  pending: boolean;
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
        pending: !!(i as Row)._op,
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

export function locationNodes(s: SyncState): (LocationRow & LocationNode)[] {
  return liveRows<LocationRow>(s, 'location').sort((a, b) => a.sortOrder - b.sortOrder || (a.createdAt < b.createdAt ? -1 : 1));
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

export interface HomeSummary {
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

// ── 寫入：先改本機（樂觀更新），再進待送佇列 ───────────────

export interface Mutation {
  id: string;
  method: 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  path: string;
  body?: unknown;
  /** 顯示在待送清單與錯誤訊息 */
  label: string;
  apply?: (s: SyncState) => SyncState;
}

const uuid = () => Crypto.randomUUID();
const nowIso = () => new Date().toISOString();
const mark = (op: string, row: object): Row => ({ ...(row as Row), _op: op, __new: true, isDeleted: false, createdAt: nowIso(), updatedAt: nowIso() });

/** 修改既有資料列：保留原本 updatedAt，讓伺服器版本一到就覆蓋 */
const patchRow = (s: SyncState, entity: string, id: string, op: string, patch: object) => {
  const cur = s.entities[entity]?.[id];
  return cur ? upsertRows(s, entity, [{ ...cur, ...patch, _op: op } as Row]) : s;
};

export const mutations = {
  createLocation(input: { name: string; parentId: string | null }, siblings: number): Mutation {
    const id = uuid();
    const op = uuid();
    return {
      id: op, method: 'POST', path: '/locations', body: { id, ...input }, label: `新增位置「${input.name}」`,
      apply: (s) => upsertRows(s, 'location', [mark(op, { id, name: input.name.trim(), parentId: input.parentId, sortOrder: siblings })]),
    };
  },
  updateLocation(id: string, patch: { name?: string; parentId?: string | null }): Mutation {
    const op = uuid();
    return { id: op, method: 'PATCH', path: `/locations/${id}`, body: patch, label: '更新位置', apply: (s) => patchRow(s, 'location', id, op, patch) };
  },
  deleteLocation(id: string, moveItemsTo?: string): Mutation {
    const op = uuid();
    return {
      id: op, method: 'DELETE', path: `/locations/${id}${moveItemsTo ? `?moveItemsTo=${moveItemsTo}` : ''}`, label: '刪除位置',
      apply: (s) => {
        let next = patchRow(s, 'location', id, op, { isDeleted: true });
        if (moveItemsTo) {
          for (const b of liveRows<BatchRow>(next, 'batch')) if (b.locationId === id) next = patchRow(next, 'batch', b.id, op, { locationId: moveItemsTo });
          for (const a of liveRows<AssetRow>(next, 'asset')) if (a.locationId === id) next = patchRow(next, 'asset', a.id, op, { locationId: moveItemsTo });
        }
        return next;
      },
    };
  },
  restoreLocation(id: string): Mutation {
    const op = uuid();
    return { id: op, method: 'POST', path: `/locations/${id}/restore`, label: '復原位置', apply: (s) => patchRow(s, 'location', id, op, { isDeleted: false }) };
  },

  createConsumable(input: {
    name: string; baseUnit: string; conversions: ItemRow['conversions']; safetyStock: number | null; trackExpiry: boolean;
    defaultLocationId: string | null; tags: string[]; initial?: { quantity: number; unit: string; expiryDate: string | null; locationId: string | null };
  }): Mutation {
    const id = uuid();
    const op = uuid();
    const batchId = uuid();
    return {
      id: op, method: 'POST', path: '/items', label: `新增「${input.name}」`,
      body: { id, trackingType: 'Consumable', ...input, initial: input.initial ? { ...input.initial, batchId } : undefined },
      apply: (s) => {
        let next = upsertRows(s, 'item', [mark(op, { id, trackingType: 'Consumable', note: null, ...input, initial: undefined })]);
        if (input.initial) {
          const q = toBase(input.initial.quantity, input.baseUnit, input.conversions, input.initial.unit) ?? 0;
          next = upsertRows(next, 'batch', [mark(op, { id: batchId, itemId: id, locationId: input.initial.locationId ?? input.defaultLocationId, expiryDate: input.trackExpiry ? input.initial.expiryDate : null, expirySource: null })]);
          next = upsertRows(next, 'transaction', [mark(op, { id: uuid(), itemId: id, batchId, type: 'In', quantityBase: q, inputQuantity: input.initial.quantity, inputUnit: input.initial.unit, reason: null })]);
        }
        return next;
      },
    };
  },
  createAsset(input: { name: string; tags: string[]; locationId: string | null; serialNumber: string | null; purchaseDate: string | null; warrantyUntil: string | null }): Mutation & { itemId: string; assetId: string } {
    const id = uuid();
    const assetId = uuid();
    const op = uuid();
    return {
      id: op, method: 'POST', path: '/items', label: `新增「${input.name}」`, itemId: id, assetId,
      body: { id, trackingType: 'Asset', name: input.name, tags: input.tags, defaultLocationId: input.locationId, asset: { id: assetId, locationId: input.locationId, serialNumber: input.serialNumber, purchaseDate: input.purchaseDate, warrantyUntil: input.warrantyUntil } },
      apply: (s) =>
        upsertRows(
          upsertRows(s, 'item', [mark(op, { id, name: input.name, trackingType: 'Asset', baseUnit: '台', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: input.locationId, tags: input.tags, note: null })]),
          'asset',
          [mark(op, { id: assetId, itemId: id, locationId: input.locationId, serialNumber: input.serialNumber, purchaseDate: input.purchaseDate, warrantyUntil: input.warrantyUntil, status: 'InUse' })],
        ),
    };
  },
  updateItem(item: ItemRow, patch: Partial<Pick<ItemRow, 'name' | 'baseUnit' | 'conversions' | 'safetyStock' | 'trackExpiry' | 'defaultLocationId' | 'tags' | 'note'>>): Mutation {
    const op = uuid();
    return {
      id: op, method: 'PATCH', path: `/items/${item.id}`, body: { ...patch, baseUpdatedAt: item.updatedAt }, label: `更新「${item.name}」`,
      apply: (s) => patchRow(s, 'item', item.id, op, patch),
    };
  },
  deleteItem(item: ItemRow): Mutation {
    const op = uuid();
    return { id: op, method: 'DELETE', path: `/items/${item.id}`, label: `刪除「${item.name}」`, apply: (s) => patchRow(s, 'item', item.id, op, { isDeleted: true }) };
  },
  restoreItem(item: ItemRow): Mutation {
    const op = uuid();
    return { id: op, method: 'POST', path: `/items/${item.id}/restore`, label: `復原「${item.name}」`, apply: (s) => patchRow(s, 'item', item.id, op, { isDeleted: false }) };
  },

  /** 庫存異動；Use／Discard 在本機以 FEFO 先扣，伺服器以同一規則確認 */
  transaction(s: SyncState, item: ItemRow, input: { type: 'In' | 'Use' | 'Discard' | 'Adjust'; quantity: number; unit: string; expiryDate?: string | null; locationId?: string | null; reason?: string | null }): Mutation | string {
    const q = toBase(Math.abs(input.quantity), item.baseUnit, item.conversions, input.unit);
    if (q === null) return `沒有「${input.unit}」這個單位`;
    const id = uuid();
    const op = uuid();
    const batchId = uuid();
    const verb = { In: '入庫', Use: '用掉', Discard: '丟棄', Adjust: '調整' }[input.type];
    const label = `${verb}「${item.name}」${Math.abs(input.quantity)} ${input.unit}`;
    const tx = (b: string, qty: number, i = 0) => mark(op, { id: i === 0 ? id : uuid(), itemId: item.id, batchId: b, type: input.type, quantityBase: qty, inputQuantity: i === 0 ? input.quantity : 0, inputUnit: input.unit, reason: input.reason ?? null, operationId: id });
    if (input.type === 'In' || (input.type === 'Adjust' && input.quantity > 0 && batchViews(s, item.id).length === 0)) {
      return {
        id: op, method: 'POST', path: `/items/${item.id}/transactions`, label,
        body: { id, type: input.type, quantity: input.quantity, unit: input.unit, batchId: input.type === 'In' ? batchId : undefined, expiryDate: input.expiryDate ?? null, locationId: input.locationId ?? null, reason: input.reason ?? null },
        apply: (st) =>
          upsertRows(
            upsertRows(st, 'batch', [mark(op, { id: batchId, itemId: item.id, locationId: input.locationId ?? item.defaultLocationId, expiryDate: item.trackExpiry ? input.expiryDate ?? null : null, expirySource: input.expiryDate ? 'Manual' : null })]),
            'transaction',
            [tx(batchId, q)],
          ),
      };
    }
    const batches = batchViews(s, item.id);
    if (input.type === 'Adjust' && input.quantity > 0) {
      const newest = [...batches].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      return {
        id: op, method: 'POST', path: `/items/${item.id}/transactions`, label, body: { id, type: 'Adjust', quantity: input.quantity, unit: input.unit, reason: input.reason ?? null },
        apply: (st) => upsertRows(st, 'transaction', [tx(newest.id, q)]),
      };
    }
    const plan = allocateUse(batches.map((b) => ({ id: b.id, expiryDate: b.expiryDate, createdAt: b.createdAt, remaining: b.remaining })), q);
    if (!plan) return `庫存不足，目前只有 ${batches.reduce((n, b) => n + b.remaining, 0)} ${item.baseUnit}`;
    return {
      id: op, method: 'POST', path: `/items/${item.id}/transactions`, label,
      body: { id, type: input.type, quantity: input.type === 'Adjust' ? input.quantity : Math.abs(input.quantity), unit: input.unit, reason: input.reason ?? null },
      apply: (st) => upsertRows(st, 'transaction', plan.map((p, i) => tx(p.batchId, -p.quantity, i))),
    };
  },
  undoTransaction(txId: string): Mutation {
    const op = uuid();
    return {
      id: op, method: 'DELETE', path: `/transactions/${txId}`, label: '復原異動',
      apply: (s) => {
        const t = getRow<TxRow>(s, 'transaction', txId);
        const opId = t?.operationId ?? txId;
        let next = s;
        for (const r of liveRows<TxRow>(s, 'transaction')) if (r.id === txId || r.operationId === opId) next = patchRow(next, 'transaction', r.id, op, { isDeleted: true });
        return next;
      },
    };
  },
  updateBatch(batchId: string, patch: { expiryDate?: string | null; locationId?: string }): Mutation {
    const op = uuid();
    return { id: op, method: 'PATCH', path: `/batches/${batchId}`, body: patch, label: '更新批次', apply: (s) => patchRow(s, 'batch', batchId, op, { ...patch, ...(patch.expiryDate !== undefined ? { expirySource: patch.expiryDate ? 'Manual' : null } : {}) }) };
  },
  assetEvent(assetId: string, input: { type: 'Repair' | 'Maintenance' | 'ConsumableReplace' | 'Dispose' | 'Sell'; eventDate: string; description: string; cost?: number | null; scheduleId?: string; consumableItemId?: string }, schedule?: ScheduleRow): Mutation {
    const id = uuid();
    const op = uuid();
    return {
      id: op, method: 'POST', path: `/assets/${assetId}/events`, body: { id, ...input }, label: '新增設備紀錄',
      apply: (s) => {
        let next = upsertRows(s, 'assetEvent', [mark(op, { id, assetId, ...input })]);
        if (input.type === 'Dispose' || input.type === 'Sell') next = patchRow(next, 'asset', assetId, op, { status: input.type === 'Dispose' ? 'Disposed' : 'Sold' });
        if (schedule) next = patchRow(next, 'schedule', schedule.id, op, { lastDoneAt: input.eventDate, nextDueAt: addDays(input.eventDate, schedule.intervalDays) });
        return next;
      },
    };
  },
};

export function maxDepth(nodes: LocationNode[], id: string) {
  return depthOf(nodes, id);
}
