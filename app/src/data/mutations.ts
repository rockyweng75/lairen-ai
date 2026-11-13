import { addDays, allocateUse, ITEM_TEMPLATES, MODULE_REGISTRY, toBase, type ModuleKey, type OpDraft } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { AssetRow, batchViews, ItemRow, ScheduleRow, TxRow } from './inventory';
import { getRow, liveRows, SyncState } from './sync';

/**
 * 寫入一律產生變更紀錄（OpDraft）；由 store 補上裝置、流水號、HLC 後套用並保存。
 * 驗證在這裡做（沒有伺服器可擋），失敗回傳中文訊息字串。
 */
export interface Mutation {
  label: string;
  ops: OpDraft[];
  /** 給畫面用（例如新建的 id） */
  ids?: Record<string, string>;
}

const uuid = () => Crypto.randomUUID();
const create = (entity: string, entityId: string, fields: Record<string, unknown>): OpDraft => ({ entity, entityId, kind: 'create', fields });
const patch = (entity: string, entityId: string, fields: Record<string, unknown>): OpDraft => ({ entity, entityId, kind: 'patch', fields });
const del = (entity: string, entityId: string): OpDraft => ({ entity, entityId, kind: 'delete' });
const restore = (entity: string, entityId: string): OpDraft => ({ entity, entityId, kind: 'restore' });

type TxType = 'In' | 'Use' | 'Discard' | 'Adjust';
const VERB: Record<TxType, string> = { In: '入庫', Use: '用掉', Discard: '丟棄', Adjust: '調整' };

export const mutations = {
  // ── 家庭 ──
  createHousehold(input: { name: string; memberId: string; displayName: string; modules: ModuleKey[]; spaces: string[]; items: string[]; devices: Record<string, string> }): Mutation & { householdId: string } {
    const householdId = uuid();
    const ops: OpDraft[] = [
      create('household', householdId, { name: input.name.trim() }),
      create('member', input.memberId, { displayName: input.displayName.trim(), role: 'Admin', devices: input.devices }),
      create('onboarding', input.memberId, { done: ['household'], hidden: false }),
    ];
    for (const m of MODULE_REGISTRY) {
      ops.push(create('module', m.key, { key: m.key, isEnabled: m.required || (!m.comingSoon && input.modules.includes(m.key)), sortOrder: m.sortOrder }));
    }
    const spaceIds = new Map<string, string>();
    input.spaces.forEach((name, i) => {
      const id = uuid();
      spaceIds.set(name, id);
      ops.push(create('location', id, { name, parentId: null, sortOrder: i }));
    });
    if (input.spaces.length) ops.push(patch('onboarding', input.memberId, { done: ['household', 'spaces'] }));
    for (const key of input.items) {
      const t = ITEM_TEMPLATES.find((x) => x.key === key);
      if (!t) continue;
      ops.push(create('item', uuid(), {
        name: t.name, trackingType: 'Consumable', baseUnit: t.baseUnit, conversions: t.conversions ?? [], safetyStock: null, trackExpiry: t.trackExpiry,
        defaultLocationId: spaceIds.get(t.defaultSpace) ?? null, tags: [t.group], note: null, templateKey: key,
      }));
    }
    return { label: '建立家庭', ops, householdId };
  },
  renameHousehold(id: string, name: string): Mutation {
    return { label: '修改家庭名稱', ops: [patch('household', id, { name: name.trim() })] };
  },
  toggleModule(key: string, isEnabled: boolean): Mutation {
    return { label: '模組開關', ops: [patch('module', key, { isEnabled })] };
  },
  onboarding(s: SyncState, memberId: string, change: { done?: string[]; hidden?: boolean }): Mutation {
    const cur = getRow<{ done: string[] }>(s, 'onboarding', memberId);
    const fields: Record<string, unknown> = {};
    if (change.done) fields.done = Array.from(new Set([...(cur?.done ?? []), ...change.done]));
    if (change.hidden !== undefined) fields.hidden = change.hidden;
    return { label: '開始使用', ops: [cur ? patch('onboarding', memberId, fields) : create('onboarding', memberId, { done: [], hidden: false, ...fields })] };
  },

  // ── 位置 ──
  createLocation(input: { name: string; parentId: string | null }, siblings: number): Mutation {
    const id = uuid();
    return { label: `新增位置「${input.name}」`, ops: [create('location', id, { name: input.name.trim(), parentId: input.parentId, sortOrder: siblings })], ids: { id } };
  },
  updateLocation(id: string, fields: { name?: string; parentId?: string | null }): Mutation {
    return { label: '更新位置', ops: [patch('location', id, fields)] };
  },
  /** 刪除位置：物品一起搬到目標位置（同一組變更紀錄） */
  deleteLocation(s: SyncState, id: string, moveItemsTo?: string): Mutation {
    const ops: OpDraft[] = [];
    if (moveItemsTo) {
      for (const b of liveRows<{ id: string; locationId: string | null }>(s, 'batch')) if (b.locationId === id) ops.push(patch('batch', b.id, { locationId: moveItemsTo }));
      for (const a of liveRows<AssetRow>(s, 'asset')) if (a.locationId === id) ops.push(patch('asset', a.id, { locationId: moveItemsTo }));
      for (const i of liveRows<ItemRow>(s, 'item')) if (i.defaultLocationId === id) ops.push(patch('item', i.id, { defaultLocationId: moveItemsTo }));
    }
    ops.push(del('location', id));
    return { label: '刪除位置', ops };
  },
  restoreLocation(id: string): Mutation {
    return { label: '復原位置', ops: [restore('location', id)] };
  },

  // ── 物品 ──
  createConsumable(input: {
    name: string; baseUnit: string; conversions: ItemRow['conversions']; safetyStock: number | null; trackExpiry: boolean;
    defaultLocationId: string | null; tags: string[]; initial?: { quantity: number; unit: string; expiryDate: string | null; locationId: string | null };
  }): Mutation {
    const id = uuid();
    const ops: OpDraft[] = [create('item', id, { name: input.name, trackingType: 'Consumable', baseUnit: input.baseUnit, conversions: input.conversions, safetyStock: input.safetyStock, trackExpiry: input.trackExpiry, defaultLocationId: input.defaultLocationId, tags: input.tags, note: null })];
    if (input.initial) {
      const batchId = uuid();
      const txId = uuid();
      const q = toBase(input.initial.quantity, input.baseUnit, input.conversions, input.initial.unit) ?? 0;
      ops.push(create('batch', batchId, { itemId: id, locationId: input.initial.locationId ?? input.defaultLocationId, expiryDate: input.trackExpiry ? input.initial.expiryDate : null, expirySource: input.trackExpiry && input.initial.expiryDate ? 'Manual' : null }));
      ops.push(create('transaction', txId, { itemId: id, batchId, type: 'In', quantityBase: q, inputQuantity: input.initial.quantity, inputUnit: input.initial.unit, reason: null, sourceMessageId: null, assetEventId: null, operationId: txId }));
    }
    return { label: `新增「${input.name}」`, ops, ids: { itemId: id } };
  },
  createAsset(input: { name: string; tags: string[]; locationId: string | null; serialNumber: string | null; purchaseDate: string | null; warrantyUntil: string | null }): Mutation & { itemId: string; assetId: string } {
    const itemId = uuid();
    const assetId = uuid();
    return {
      label: `新增「${input.name}」`, itemId, assetId,
      ops: [
        create('item', itemId, { name: input.name, trackingType: 'Asset', baseUnit: '台', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: input.locationId, tags: input.tags, note: null }),
        create('asset', assetId, { itemId, locationId: input.locationId, serialNumber: input.serialNumber, purchaseDate: input.purchaseDate, warrantyUntil: input.warrantyUntil, status: 'InUse' }),
      ],
    };
  },
  /** 類型建立後不可更改（不接受 trackingType） */
  updateItem(item: ItemRow, fields: Partial<Pick<ItemRow, 'name' | 'baseUnit' | 'conversions' | 'safetyStock' | 'trackExpiry' | 'defaultLocationId' | 'tags' | 'note'>>): Mutation {
    return { label: `更新「${item.name}」`, ops: [patch('item', item.id, fields)] };
  },
  deleteItem(item: ItemRow): Mutation {
    return { label: `刪除「${item.name}」`, ops: [del('item', item.id)] };
  },
  restoreItem(item: ItemRow): Mutation {
    return { label: `復原「${item.name}」`, ops: [restore('item', item.id)] };
  },

  /** 庫存異動；Use／Discard 依 FEFO 決定扣哪些批次並寫進紀錄，其他裝置照紀錄套用 */
  transaction(s: SyncState, item: ItemRow, input: { type: TxType; quantity: number; unit: string; expiryDate?: string | null; locationId?: string | null; reason?: string | null; assetEventId?: string | null }): (Mutation & { txId: string }) | string {
    const q = toBase(Math.abs(input.quantity), item.baseUnit, item.conversions, input.unit);
    if (q === null) return `沒有「${input.unit}」這個單位`;
    if (q === 0) return '數量不可為 0';
    const txId = uuid();
    const label = `${VERB[input.type]}「${item.name}」${Math.abs(input.quantity)} ${input.unit}`;
    const tx = (batchId: string, qty: number, first: boolean) =>
      create('transaction', first ? txId : uuid(), {
        itemId: item.id, batchId, type: input.type, quantityBase: qty, inputQuantity: first ? input.quantity : 0, inputUnit: input.unit,
        reason: input.reason ?? null, sourceMessageId: null, assetEventId: input.assetEventId ?? null, operationId: txId,
      });
    const batches = batchViews(s, item.id);
    if (input.type === 'In' || (input.type === 'Adjust' && input.quantity > 0 && batches.length === 0)) {
      if (input.quantity < 0) return '入庫數量需大於 0';
      const batchId = uuid();
      return {
        label, txId,
        ops: [
          create('batch', batchId, { itemId: item.id, locationId: input.locationId ?? item.defaultLocationId, expiryDate: item.trackExpiry ? input.expiryDate ?? null : null, expirySource: item.trackExpiry && input.expiryDate ? 'Manual' : null }),
          tx(batchId, q, true),
        ],
      };
    }
    if (input.type === 'Adjust' && input.quantity > 0) {
      const newest = [...batches].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      return { label, txId, ops: [tx(newest.id, q, true)] };
    }
    const plan = allocateUse(batches.map((b) => ({ id: b.id, expiryDate: b.expiryDate, createdAt: b.createdAt, remaining: b.remaining })), q);
    if (!plan) return `庫存不足，目前只有 ${Math.round(batches.reduce((n, b) => n + b.remaining, 0) * 1000) / 1000} ${item.baseUnit}`;
    return { label, txId, ops: plan.map((p, i) => tx(p.batchId, -p.quantity, i === 0)) };
  },
  /** 復原一次異動（同 operationId 一起） */
  undoTransaction(s: SyncState, txId: string): Mutation {
    const t = getRow<TxRow>(s, 'transaction', txId);
    const op = t?.operationId ?? txId;
    const rows = liveRows<TxRow>(s, 'transaction').filter((r) => r.id === txId || r.operationId === op);
    const ops: OpDraft[] = rows.map((r) => del('transaction', r.id));
    // 入庫產生的批次一併隱藏
    for (const r of rows) if (r.type === 'In') ops.push(del('batch', r.batchId));
    return { label: '復原異動', ops };
  },
  /** 合併後出現負庫存：盤點補回到 0 */
  fixShortage(batchId: string, item: ItemRow, shortage: number): Mutation {
    const txId = uuid();
    return {
      label: `盤點「${item.name}」`,
      ops: [create('transaction', txId, { itemId: item.id, batchId, type: 'Adjust', quantityBase: shortage, inputQuantity: shortage, inputUnit: item.baseUnit, reason: '同時使用造成的庫存差異', sourceMessageId: null, assetEventId: null, operationId: txId })],
    };
  },
  updateBatch(batchId: string, fields: { expiryDate?: string | null; locationId?: string }): Mutation {
    const f: Record<string, unknown> = { ...fields };
    if (fields.expiryDate !== undefined) f.expirySource = fields.expiryDate ? 'Manual' : null;
    return { label: '更新批次', ops: [patch('batch', batchId, f)] };
  },
  /** 開始使用時快速填數量：入庫並把安全存量設為一半 */
  quantities(s: SyncState, list: Array<{ item: ItemRow; quantity: number }>, memberId: string): Mutation {
    const ops: OpDraft[] = [];
    for (const { item, quantity } of list) {
      if (quantity <= 0) continue;
      const m = mutations.transaction(s, item, { type: 'In', quantity, unit: item.baseUnit, reason: '開始使用時填寫' });
      if (typeof m === 'string') continue;
      ops.push(...m.ops);
      if (item.safetyStock == null) ops.push(patch('item', item.id, { safetyStock: Math.max(1, Math.floor(quantity / 2)) }));
    }
    ops.push(...mutations.onboarding(s, memberId, { done: ['itemQty'] }).ops);
    return { label: '填寫數量', ops };
  },

  // ── 設備 ──
  updateAsset(assetId: string, fields: Partial<Pick<AssetRow, 'locationId' | 'serialNumber' | 'purchaseDate' | 'warrantyUntil'>>): Mutation {
    return { label: '更新設備資料', ops: [patch('asset', assetId, fields)] };
  },
  assetEvent(
    s: SyncState,
    asset: AssetRow,
    input: { type: 'Repair' | 'Maintenance' | 'ConsumableReplace' | 'Dispose' | 'Sell'; eventDate: string; description: string; cost?: number | null; scheduleId?: string; consumableItem?: ItemRow; consumableQuantity?: number },
  ): Mutation | string {
    const id = uuid();
    const ops: OpDraft[] = [create('assetEvent', id, { assetId: asset.id, type: input.type, eventDate: input.eventDate, description: input.description, cost: input.cost ?? null, income: null, sourceMessageId: null })];
    if (input.type === 'Dispose' || input.type === 'Sell') ops.push(patch('asset', asset.id, { status: input.type === 'Dispose' ? 'Disposed' : 'Sold' }));
    if (input.type === 'Repair' && asset.status === 'Repairing') ops.push(patch('asset', asset.id, { status: 'InUse' }));
    if (input.scheduleId) {
      const sch = getRow<ScheduleRow>(s, 'schedule', input.scheduleId);
      if (sch) ops.push(patch('schedule', sch.id, { lastDoneAt: input.eventDate, nextDueAt: addDays(input.eventDate, sch.intervalDays) }));
    }
    if (input.type === 'ConsumableReplace' && input.consumableItem) {
      const m = mutations.transaction(s, input.consumableItem, { type: 'Use', quantity: input.consumableQuantity ?? 1, unit: input.consumableItem.baseUnit, reason: '設備更換耗材', assetEventId: id });
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
    }
    return { label: '新增設備紀錄', ops, ids: { id } };
  },
  addSchedule(assetId: string, input: { title: string; intervalDays: number; startFrom: string; type?: 'Maintenance' | 'ConsumableReplace' }): Mutation {
    const id = uuid();
    return {
      label: `新增排程「${input.title}」`,
      ops: [create('schedule', id, { assetId, type: input.type ?? 'Maintenance', title: input.title, consumableItemId: null, intervalDays: input.intervalDays, lastDoneAt: input.startFrom, nextDueAt: addDays(input.startFrom, input.intervalDays) })],
    };
  },
  deleteSchedule(id: string): Mutation {
    return { label: '刪除排程', ops: [del('schedule', id)] };
  },
  addDocument(assetId: string, input: { type: string; photo: string; mimeType: string }): Mutation {
    const id = uuid();
    return { label: '新增憑證', ops: [create('document', id, { assetId, type: input.type, photo: input.photo, mimeType: input.mimeType, takenAt: new Date().toISOString(), note: null })], ids: { id } };
  },
  deleteDocument(id: string): Mutation {
    return { label: '刪除憑證', ops: [del('document', id)] };
  },
  restoreDocument(id: string): Mutation {
    return { label: '復原憑證', ops: [restore('document', id)] };
  },

  // ── 成員 ──
  joinMember(memberId: string, displayName: string, devices: Record<string, string>): Mutation {
    return {
      label: '加入家庭',
      ops: [create('member', memberId, { displayName: displayName.trim(), role: 'Member', devices }), create('onboarding', memberId, { done: ['household', 'spaces', 'invite'], hidden: false })],
    };
  },
  updateMember(id: string, fields: { displayName?: string; role?: 'Admin' | 'Member' }): Mutation {
    return { label: '更新成員', ops: [patch('member', id, fields)] };
  },
  removeMember(id: string): Mutation {
    return { label: '移除成員', ops: [del('member', id)] };
  },
  /** 發布這台裝置的公鑰（換金鑰時用來包裝新金鑰） */
  publishDevice(memberId: string, devices: Record<string, string>): Mutation {
    return { label: '登記裝置', ops: [patch('member', memberId, { devices })] };
  },
  /** 換金鑰：把新金鑰分別包裝給每台裝置（用舊金鑰加密傳送，被移除的人沒有私鑰解不開） */
  keyGrants(grants: Array<{ epoch: number; recipient: string; from: string; wrapped: string }>): Mutation {
    return { label: '更換家庭金鑰', ops: grants.map((g) => create('keyring', `${g.epoch}:${g.recipient}`, g)) };
  },
  restoreMember(id: string): Mutation {
    return { label: '復原成員', ops: [restore('member', id)] };
  },
};
