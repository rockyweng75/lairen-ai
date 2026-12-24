import { addDays, allocateUse, toBase, type OpDraft } from '@home/shared';
import { AssetEventRow, AssetRow, batchViews, ItemRow, ScheduleRow, TxRow } from './data';
import { autoShoppingDraft, hasPendingShopping, type EntryFields, type PurchaseLineRow, type ShoppingRow } from '../ledger/data';
import { aliasId, barcodeId, findInvoice, invoiceId } from './scan';
import type { PurchaseSource } from './purchases';
import type { InvoiceParsed } from '@home/shared';
import { getRow, liveRows, SyncState } from '../../data/sync';
import { CIRCLE_MODES_READY, nextLoanStatus, type CircleMode, type LoanAction, type LoanStatus } from '@home/shared';
import { create, patch, del, restore, uuid, type Mutation } from '../../data/mutationKit';
import { coreMutations } from '../../data/coreMutations';
import { entryOp } from '../ledger/mutations';

/**
 * 居家倉管的寫入：位置、物品、設備、採購清單、快速輸入、親友圈（issue 250 從 data/mutations.ts 搬來）。
 * 呼叫端一律用 data/mutations.ts 的 mutations（彙整所有模組）；模組內部可直接用本檔的物件。
 */
type TxType = 'In' | 'Use' | 'Discard' | 'Adjust';

const VERB: Record<TxType, string> = { In: '入庫', Use: '用掉', Discard: '丟棄', Adjust: '調整' };

/** 一次採購會建立的資料（同一個 operationId） */
const PURCHASE_ENTITIES = ['purchase', 'purchaseLine', 'ledgerEntry', 'batch', 'transaction', 'asset', 'invoice', 'productAlias', 'itemBarcode', 'planCompletion'];

export const inventoryMutations = {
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
    defaultLocationId: string | null; tags: string[]; icon?: string | null; initial?: { quantity: number; unit: string; expiryDate: string | null; locationId: string | null };
  }): Mutation {
    const id = uuid();
    const ops: OpDraft[] = [create('item', id, { name: input.name, trackingType: 'Consumable', baseUnit: input.baseUnit, conversions: input.conversions, safetyStock: input.safetyStock, trackExpiry: input.trackExpiry, defaultLocationId: input.defaultLocationId, tags: input.tags, note: null, icon: input.icon ?? null })];
    if (input.initial) {
      const batchId = uuid();
      const txId = uuid();
      const q = toBase(input.initial.quantity, input.baseUnit, input.conversions, input.initial.unit) ?? 0;
      ops.push(create('batch', batchId, { itemId: id, locationId: input.initial.locationId ?? input.defaultLocationId, expiryDate: input.trackExpiry ? input.initial.expiryDate : null, expirySource: input.trackExpiry && input.initial.expiryDate ? 'Manual' : null }));
      ops.push(create('transaction', txId, { itemId: id, batchId, type: 'In', quantityBase: q, inputQuantity: input.initial.quantity, inputUnit: input.initial.unit, reason: null, sourceMessageId: null, assetEventId: null, operationId: txId }));
    }
    return { label: `新增「${input.name}」`, ops, ids: { itemId: id } };
  },
  createAsset(input: { name: string; tags: string[]; icon?: string | null; locationId: string | null; serialNumber: string | null; purchaseDate: string | null; warrantyUntil: string | null }): Mutation & { itemId: string; assetId: string } {
    const itemId = uuid();
    const assetId = uuid();
    return {
      label: `新增「${input.name}」`, itemId, assetId,
      ops: [
        create('item', itemId, { name: input.name, trackingType: 'Asset', baseUnit: '台', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: input.locationId, tags: input.tags, note: null, icon: input.icon ?? null }),
        create('asset', assetId, { itemId, locationId: input.locationId, serialNumber: input.serialNumber, purchaseDate: input.purchaseDate, warrantyUntil: input.warrantyUntil, status: 'InUse' }),
      ],
    };
  },
  /** 類型建立後不可更改（不接受 trackingType） */
  updateItem(item: ItemRow, fields: Partial<Pick<ItemRow, 'name' | 'baseUnit' | 'conversions' | 'safetyStock' | 'trackExpiry' | 'defaultLocationId' | 'tags' | 'note' | 'icon'>>, s?: SyncState): Mutation {
    // 型別之外也在執行時擋：傳進 trackingType（例如舊版或外部資料）一律不寫
    const { trackingType: _ignored, ...safe } = fields as typeof fields & { trackingType?: unknown };
    const ops: OpDraft[] = [patch('item', item.id, safe)];
    // 調高安全存量後低於標準：自動加入採購清單
    if (s && fields.safetyStock !== undefined && item.trackingType === 'Consumable') {
      const stock = batchViews(s, item.id).reduce((n, b) => n + b.remaining, 0);
      const auto = autoShoppingDraft({ ...item, ...fields, safetyStock: fields.safetyStock ?? null }, stock);
      if (auto && !hasPendingShopping(s, item.id)) ops.push(create('shopping', uuid(), auto));
    }
    return { label: `更新「${item.name}」`, ops };
  },
  deleteItem(item: ItemRow): Mutation {
    return { label: `刪除「${item.name}」`, ops: [del('item', item.id)] };
  },
  restoreItem(item: ItemRow): Mutation {
    return { label: `復原「${item.name}」`, ops: [restore('item', item.id)] };
  },

  /** 庫存異動；Use／Discard 依 FEFO 決定扣哪些批次並寫進紀錄，其他裝置照紀錄套用 */
  transaction(s: SyncState, item: ItemRow, input: { type: TxType; quantity: number; unit: string; expiryDate?: string | null; locationId?: string | null; reason?: string | null; assetEventId?: string | null; operationId?: string; occurredOn?: string | null }): (Mutation & { txId: string }) | string {
    const q = toBase(Math.abs(input.quantity), item.baseUnit, item.conversions, input.unit);
    if (q === null) return `沒有「${input.unit}」這個單位`;
    if (q === 0) return '數量不可為 0';
    const txId = uuid();
    const label = `${VERB[input.type]}「${item.name}」${Math.abs(input.quantity)} ${input.unit}`;
    const tx = (batchId: string, qty: number, first: boolean) =>
      create('transaction', first ? txId : uuid(), {
        itemId: item.id, batchId, type: input.type, quantityBase: qty, inputQuantity: first ? input.quantity : 0, inputUnit: input.unit,
        reason: input.reason ?? null, sourceMessageId: null, assetEventId: input.assetEventId ?? null, operationId: input.operationId ?? txId,
        ...(input.occurredOn ? { occurredOn: input.occurredOn } : {}),
      });
    const batches = batchViews(s, item.id);
    if (input.type === 'In' || (input.type === 'Adjust' && input.quantity > 0 && batches.length === 0)) {
      if (input.quantity < 0) return '入庫數量需大於 0';
      const batchId = uuid();
      return {
        label, txId,
        ops: [
          create('batch', batchId, { itemId: item.id, locationId: input.locationId ?? item.defaultLocationId, expiryDate: item.trackExpiry ? input.expiryDate ?? null : null, expirySource: item.trackExpiry && input.expiryDate ? 'Manual' : null, operationId: input.operationId ?? txId }),
          tx(batchId, q, true),
        ],
      };
    }
    if (input.type === 'Adjust' && input.quantity > 0) {
      const newest = [...batches].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      return { label, txId, ops: [tx(newest.id, q, true)] };
    }
    const plan = allocateUse(batches.map((b) => ({ id: b.id, expiryDate: b.expiryDate, createdAt: b.createdAt, remaining: b.remaining })), q);
    const stockNow = batches.reduce((n, b) => n + b.remaining, 0);
    if (!plan) return `庫存不足，目前只有 ${Math.round(stockNow * 1000) / 1000} ${item.baseUnit}`;
    const ops = plan.map((p, i) => tx(p.batchId, -p.quantity, i === 0));
    // 低於安全存量：自動加入採購清單（已有待買項目就不重複）
    const auto = autoShoppingDraft(item, stockNow - q);
    if (auto && !hasPendingShopping(s, item.id)) ops.push(create('shopping', uuid(), { ...auto, operationId: input.operationId ?? txId }));
    return { label, txId, ops };
  },
  /**
   * 用完再補登：用完 1 個基本單位，或全部用完；日期可選過去。
   * 全部用完時一定加入採購清單（沿用上次買進的數量與單位）。
   */
  markUsedUp(s: SyncState, item: ItemRow, input: { amount: 'one' | 'all'; date: string }): (Mutation & { txId: string }) | string {
    const stock = batchViews(s, item.id).reduce((n, b) => n + b.remaining, 0);
    if (stock <= 0) return `「${item.name}」已經沒有庫存`;
    const quantity = input.amount === 'all' ? stock : Math.min(1, stock);
    const m = inventoryMutations.transaction(s, item, { type: 'Use', quantity, unit: item.baseUnit, reason: '用完補登', occurredOn: input.date });
    if (typeof m === 'string') return m;
    if (input.amount === 'all' && !hasPendingShopping(s, item.id) && !m.ops.some((o) => o.entity === 'shopping')) {
      const lastIn = liveRows<TxRow>(s, 'transaction').filter((t) => t.itemId === item.id && t.type === 'In' && t.inputQuantity > 0).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      m.ops.push(create('shopping', uuid(), { itemId: item.id, name: item.name, quantity: lastIn?.inputQuantity ?? 1, unit: lastIn?.inputUnit ?? item.baseUnit, source: 'Auto', status: 'Pending', checked: false, operationId: m.txId }));
    }
    return { ...m, label: input.amount === 'all' ? `「${item.name}」全部用完` : `「${item.name}」用完 1 ${item.baseUnit}` };
  },
  /** 復原一次異動（同 operationId 一起） */
  undoTransaction(s: SyncState, txId: string): Mutation {
    const t = getRow<TxRow>(s, 'transaction', txId);
    const op = t?.operationId ?? txId;
    const rows = liveRows<TxRow>(s, 'transaction').filter((r) => r.id === txId || r.operationId === op);
    const ops: OpDraft[] = rows.map((r) => del('transaction', r.id));
    // 入庫產生的批次一併隱藏
    for (const r of rows) if (r.type === 'In') ops.push(del('batch', r.batchId));
    // 這次異動自動加入的採購項目一併撤銷（還沒買的才撤）
    for (const r of liveRows<ShoppingRow & { operationId?: string }>(s, 'shopping')) if (r.operationId === op && r.status === 'Pending') ops.push(del('shopping', r.id));
    return { label: '復原異動', ops };
  },
  /**
   * 整批用完或丟棄（到期總覽左滑）：只扣這一批的剩餘數量，不走 FEFO；
   * 低於安全存量時照常自動加入採購清單。復原用 undoTransaction(txId)。
   */
  batchOut(s: SyncState, item: ItemRow, batchId: string, type: 'Use' | 'Discard', reason?: string | null): (Mutation & { txId: string }) | string {
    const batches = batchViews(s, item.id);
    const b = batches.find((x) => x.id === batchId);
    if (!b || b.remaining <= 0) return `這批「${item.name}」已經沒有庫存`;
    const txId = uuid();
    const stockNow = batches.reduce((n, x) => n + x.remaining, 0);
    const ops: OpDraft[] = [create('transaction', txId, {
      itemId: item.id, batchId, type, quantityBase: -b.remaining, inputQuantity: b.remaining, inputUnit: item.baseUnit,
      reason: reason ?? (type === 'Discard' ? '過期' : null), sourceMessageId: null, assetEventId: null, operationId: txId,
    })];
    const auto = autoShoppingDraft(item, stockNow - b.remaining);
    if (auto && !hasPendingShopping(s, item.id)) ops.push(create('shopping', uuid(), { ...auto, operationId: txId }));
    return { label: `${type === 'Use' ? '用完' : '丟棄'}這批「${item.name}」`, txId, ops };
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
      const m = inventoryMutations.transaction(s, item, { type: 'In', quantity, unit: item.baseUnit, reason: '開始使用時填寫' });
      if (typeof m === 'string') continue;
      ops.push(...m.ops);
      if (item.safetyStock == null) ops.push(patch('item', item.id, { safetyStock: Math.max(1, Math.floor(quantity / 2)) }));
    }
    ops.push(...coreMutations.onboarding(s, memberId, { done: ['itemQty'] }).ops);
    return { label: '填寫數量', ops };
  },


  // ── 設備 ──
  updateAsset(assetId: string, fields: Partial<Pick<AssetRow, 'locationId' | 'serialNumber' | 'purchaseDate' | 'warrantyUntil'>>): Mutation {
    return { label: '更新設備資料', ops: [patch('asset', assetId, fields)] };
  },
  /** 計時器（#65）洗衣、烘衣結束時記一筆「使用一次」（用於保養次數）；undo 刪掉這筆 */
  assetUse(asset: AssetRow, eventDate: string, description: string): (Mutation & { undo: Mutation }) | string {
    if (asset.status !== 'InUse') return '這台設備不是使用中';
    const id = uuid();
    return {
      label: '記錄使用一次',
      ops: [create('assetEvent', id, { assetId: asset.id, type: 'Use', eventDate, description: description.slice(0, 50), cost: null, income: null, sourceMessageId: null })],
      undo: { label: '復原使用紀錄', ops: [del('assetEvent', id)] },
    };
  },
  assetEvent(
    s: SyncState,
    asset: AssetRow,
    input: { type: 'Repair' | 'Maintenance' | 'ConsumableReplace' | 'Dispose' | 'Sell' | 'Use'; eventDate: string; description: string; cost?: number | null; scheduleId?: string; consumableItem?: ItemRow; consumableQuantity?: number; replacedByItemId?: string | null },
  ): (Mutation & { undo: Mutation }) | string {
    const id = uuid();
    if (input.replacedByItemId && input.replacedByItemId === asset.itemId) return '不能替換成自己';
    const undo: OpDraft[] = [];
    const ops: OpDraft[] = [create('assetEvent', id, {
      assetId: asset.id, type: input.type, eventDate: input.eventDate, description: input.description, cost: input.cost ?? null, income: null, sourceMessageId: null,
      ...((input.type === 'Dispose' || input.type === 'Sell') && input.replacedByItemId ? { replacedByItemId: input.replacedByItemId } : {}),
    })];
    const statusTo = input.type === 'Dispose' ? 'Disposed' : input.type === 'Sell' ? 'Sold' : input.type === 'Repair' && asset.status === 'Repairing' ? 'InUse' : null;
    if (statusTo) {
      ops.push(patch('asset', asset.id, { status: statusTo }));
      undo.push(patch('asset', asset.id, { status: asset.status }));
    }
    if (input.scheduleId) {
      const sch = getRow<ScheduleRow>(s, 'schedule', input.scheduleId);
      if (sch) {
        ops.push(patch('schedule', sch.id, { lastDoneAt: input.eventDate, nextDueAt: addDays(input.eventDate, sch.intervalDays) }));
        undo.push(patch('schedule', sch.id, { lastDoneAt: sch.lastDoneAt, nextDueAt: sch.nextDueAt }));
      }
    }
    if (input.type === 'ConsumableReplace' && input.consumableItem) {
      const m = inventoryMutations.transaction(s, input.consumableItem, { type: 'Use', quantity: input.consumableQuantity ?? 1, unit: input.consumableItem.baseUnit, reason: '設備更換耗材', assetEventId: id });
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
    }
    // 設備花費（保養、維修）同步記入家計簿「居家維護」
    let entryId: string | undefined;
    if (input.cost && input.cost > 0 && (input.type === 'Repair' || input.type === 'Maintenance' || input.type === 'ConsumableReplace')) {
      entryId = uuid();
      const name = getRow<ItemRow>(s, 'item', asset.itemId)?.name ?? '設備';
      ops.push(entryOp(entryId, { type: 'Expense', amount: input.cost, date: input.eventDate, category: 'home', paymentMethod: 'Cash', note: `${name} ${input.type === 'Repair' ? '維修' : '保養'}${input.description ? `・${input.description}` : ''}`, source: 'Repair', sourceRefId: id }, null, undefined, id));
    }
    // 復原：新增的紀錄（含家計簿、耗材扣庫存）隱藏，狀態與排程改回原本的值
    const undoOps = [...ops.filter((o) => o.kind === 'create').map((o) => del(o.entity, o.entityId)), ...undo];
    return { label: '新增設備紀錄', ops, ids: entryId ? { id, entryId } : { id }, undo: { label: '復原設備紀錄', ops: undoOps } };
  },
  /** 丟棄或轉賣後恢復使用：狀態改回使用中，最近一筆丟棄／轉賣紀錄隱藏 */
  reinstateAsset(s: SyncState, asset: AssetRow): (Mutation & { undo: Mutation }) | string {
    if (asset.status !== 'Disposed' && asset.status !== 'Sold') return '這個設備還在使用中';
    const last = liveRows<AssetEventRow>(s, 'assetEvent').filter((e) => e.assetId === asset.id && (e.type === 'Dispose' || e.type === 'Sell')).sort((a, b) => (a.eventDate === b.eventDate ? (a.createdAt < b.createdAt ? 1 : -1) : a.eventDate < b.eventDate ? 1 : -1))[0];
    return {
      label: '恢復使用', ops: [patch('asset', asset.id, { status: 'InUse' }), ...(last ? [del('assetEvent', last.id)] : [])],
      undo: { label: '復原恢復使用', ops: [patch('asset', asset.id, { status: asset.status }), ...(last ? [restore('assetEvent', last.id)] : [])] },
    };
  },
  /** 維修中（data-model Asset.Status Repairing）：之後記一筆「維修」會自動改回使用中 */
  setRepairing(asset: AssetRow, on: boolean): (Mutation & { undo: Mutation }) | string {
    if (asset.status === 'Disposed' || asset.status === 'Sold') return '這個設備已經不在使用';
    const to = on ? 'Repairing' : 'InUse';
    if (asset.status === to) return on ? '已經是維修中' : '已經是使用中';
    return { label: on ? '標記維修中' : '改回使用中', ops: [patch('asset', asset.id, { status: to })], undo: { label: '復原', ops: [patch('asset', asset.id, { status: asset.status })] } };
  },
  addSchedule(assetId: string, input: { title: string; intervalDays: number; startFrom: string; type?: 'Maintenance' | 'ConsumableReplace' }): Mutation {
    const id = uuid();
    return {
      label: `新增排程「${input.title}」`,
      ops: [create('schedule', id, { assetId, type: input.type ?? 'Maintenance', title: input.title, consumableItemId: null, intervalDays: input.intervalDays, lastDoneAt: input.startFrom, nextDueAt: addDays(input.startFrom, input.intervalDays) })],
    };
  },
  /** 保養排程延後 N 天（預設 7）；復原用 setScheduleDue(id, 原本的 nextDueAt) */
  postponeSchedule(sch: ScheduleRow, days = 7): Mutation | string {
    if (!(days > 0)) return '延後天數需大於 0';
    return { label: '延後保養', ops: [patch('schedule', sch.id, { nextDueAt: addDays(sch.nextDueAt, days) })] };
  },
  /** 略過這次：不記保養紀錄，從今天起重算下一次（今天＋間隔天數） */
  skipSchedule(sch: ScheduleRow, today: string): Mutation | string {
    if (!(sch.intervalDays > 0)) return '排程間隔需大於 0';
    return { label: '略過這次保養', ops: [patch('schedule', sch.id, { nextDueAt: addDays(today, sch.intervalDays) })] };
  },
  /** 直接設定下次到期日（延後、略過的復原） */
  setScheduleDue(id: string, nextDueAt: string): Mutation {
    return { label: '還原保養日期', ops: [patch('schedule', id, { nextDueAt })] };
  },
  /** 保固「不再提醒」：只影響到期總覽與通知，不改保固日期 */
  setWarrantyReminder(assetId: string, off: boolean): Mutation {
    return { label: off ? '保固不再提醒' : '恢復保固提醒', ops: [patch('asset', assetId, { warrantyReminderOff: off })] };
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


  // ── 採購清單 ──
  addShopping(input: { itemId: string | null; name: string; quantity: number; unit: string }): Mutation {
    const id = uuid();
    return { label: `加入「${input.name}」`, ops: [create('shopping', id, { ...input, source: 'Manual', status: 'Pending', checked: false })], ids: { id } };
  },
  updateShopping(id: string, fields: Partial<Pick<ShoppingRow, 'quantity' | 'unit' | 'name' | 'checked'>>): Mutation {
    return { label: '更新採購項目', ops: [patch('shopping', id, fields)] };
  },
  /** 勾選／取消勾選（App 與桌面小工具共用）；只有待買的項目可以勾 */
  toggleShopping(s: SyncState, id: string, checked?: boolean): Mutation | string {
    const r = getRow<ShoppingRow>(s, 'shopping', id);
    if (!r || r.status !== 'Pending') return '這個項目已經不在待買清單上';
    const next = checked ?? !r.checked;
    return { label: next ? `勾選「${r.name}」` : `取消勾選「${r.name}」`, ops: [patch('shopping', id, { checked: next })] };
  },
  deleteShopping(id: string): Mutation {
    return { label: '刪除採購項目', ops: [del('shopping', id)] };
  },
  restoreShopping(id: string): Mutation {
    return { label: '復原採購項目', ops: [restore('shopping', id)] };
  },

  /**
   * 採購（完成採購與補登共用）：一次寫入入庫、劃掉清單、家計簿支出，全部帶同一個 operationId 以便整筆復原。
   * 金額可留空：帳目標記待補（不計入合計）。
   */
  purchase(
    s: SyncState,
    input: {
      date: string; store: string; paymentMethod: string; ownerUserId: string | null; total: number | null;
      lines: Array<{ itemId: string | null; freeText?: string | null; quantity: number; unit: string; amount?: number | null; shoppingListItemId?: string | null; unplannedReason?: string | null; expiryDate?: string | null; sourceName?: string | null }>;
      /** 從哪裡記的：發票、收據照片、補登、採購清單、助手 */
      source?: PurchaseSource;
      /** 個人帳加密 */
      seal?: (f: EntryFields) => string;
      category?: string;
      /** 預約採購的待辦：完成採購時一起打勾（同一個 operationId，撤銷採購時一起取消） */
      tripCompletions?: Array<{ eventId: string; occurrence: string }>;
      memberId?: string | null;
    },
  ): (Mutation & { operationId: string; purchaseId: string }) | string {
    if (!input.lines.length) return '請至少加入一個品項';
    const op = uuid();
    const purchaseId = uuid();
    const entryId = uuid();
    const ops: OpDraft[] = [];
    const names: string[] = [];
    const items = new Map(liveRows<ItemRow>(s, 'item').map((i) => [i.id, i]));
    const shopping = liveRows<ShoppingRow>(s, 'shopping');
    for (const l of input.lines) {
      const item = l.itemId ? items.get(l.itemId) : undefined;
      if (l.itemId && !item) return '找不到品項，可能已被刪除';
      if (!(l.quantity > 0)) return `「${item?.name ?? l.freeText}」數量需大於 0`;
      if (!l.itemId && !l.freeText?.trim()) return '請輸入品項名稱';
      names.push(item?.name ?? l.freeText!.trim());
      if (item?.trackingType === 'Consumable') {
        const m = inventoryMutations.transaction(s, item, { type: 'In', quantity: l.quantity, unit: l.unit, expiryDate: l.expiryDate ?? null, reason: input.store ? `${input.store} 採購` : '採購', operationId: op });
        if (typeof m === 'string') return m;
        ops.push(...m.ops);
      } else if (item?.trackingType === 'Asset') {
        for (let i = 0; i < Math.max(1, Math.round(l.quantity)); i++) {
          ops.push(create('asset', uuid(), { itemId: item.id, locationId: item.defaultLocationId, serialNumber: null, purchaseDate: input.date, warrantyUntil: null, status: 'InUse', operationId: op }));
        }
      }
      ops.push(create('purchaseLine', uuid(), {
        purchaseId, itemId: l.itemId, freeText: l.freeText ?? null, quantity: l.quantity, unit: l.unit, amount: input.ownerUserId ? null : l.amount ?? null,
        shoppingListItemId: l.shoppingListItemId ?? null, unplannedReason: l.shoppingListItemId ? null : l.unplannedReason ?? null, expiryDate: l.expiryDate ?? null, operationId: op,
        ...(l.sourceName?.trim() ? { sourceName: l.sourceName.trim() } : {}),
      }));
      // 劃掉清單：指定的項目，以及同一物品其他待買的自動項目
      const done = shopping.filter((r) => r.status === 'Pending' && (r.id === l.shoppingListItemId || (l.itemId && r.itemId === l.itemId && (r.source === 'Auto' || r.id === l.shoppingListItemId))));
      for (const r of done) ops.push(patch('shopping', r.id, { status: 'Bought', checked: false, boughtBy: op }));
    }
    const lineSum = input.lines.reduce((n, l) => n + (l.amount ?? 0), 0);
    const total = input.total ?? (input.lines.some((l) => l.amount != null) ? lineSum : null);
    const fields: EntryFields = {
      type: 'Expense', amount: total, date: input.date, category: input.category ?? 'daily', paymentMethod: input.paymentMethod,
      note: `${input.store ? `${input.store}・` : ''}${names.slice(0, 3).join('、')}${names.length > 3 ? ` 等 ${names.length} 項` : ''}`, source: 'Purchase', sourceRefId: purchaseId,
    };
    // 個人帳：金額只放在加密的帳目裡，採購紀錄不留金額
    ops.push(create('purchase', purchaseId, { date: input.date, store: input.store, paymentMethod: input.paymentMethod, total: input.ownerUserId ? null : total, ownerUserId: input.ownerUserId, ledgerEntryId: entryId, operationId: op, source: input.source ?? 'Manual' }));
    ops.push(entryOp(entryId, fields, input.ownerUserId, input.seal, op));
    const doneIds = new Set(liveRows<{ id: string }>(s, 'planCompletion').map((r) => r.id));
    for (const c of input.tripCompletions ?? []) {
      const id = `${c.eventId}:${c.occurrence}`;
      if (!doneIds.has(id)) ops.push(create('planCompletion', id, { eventId: c.eventId, date: c.occurrence, completedBy: input.memberId ?? null, operationId: op, purchaseId }));
    }
    return { label: `採購 ${names.length} 項`, ops, operationId: op, purchaseId, ids: { purchaseId } };
  },
  /**
   * 整筆撤銷採購：刪除同一 operationId 建立的資料，清單項目恢復待買。
   * 被撤銷的資料標記 undoneBy，供 restorePurchase 只還原這次撤銷的部分。
   */
  undoPurchase(s: SyncState, operationId: string): Mutation {
    const ops: OpDraft[] = [];
    for (const entity of PURCHASE_ENTITIES) {
      for (const r of liveRows<{ id: string; operationId?: string }>(s, entity)) if (r.operationId === operationId) ops.push(patch(entity, r.id, { undoneBy: operationId }), del(entity, r.id));
    }
    for (const r of liveRows<ShoppingRow & { boughtBy?: string }>(s, 'shopping')) if (r.boughtBy === operationId) ops.push(patch('shopping', r.id, { status: 'Pending', boughtBy: null, checked: true, undoneBy: operationId }));
    // 登錄發票時一併新增的物品：之後沒有其他異動才一起撤銷
    const txs = liveRows<TxRow & { operationId?: string }>(s, 'transaction');
    for (const r of liveRows<ItemRow & { operationId?: string }>(s, 'item')) {
      if (r.operationId === operationId && !txs.some((t) => t.itemId === r.id && t.operationId !== operationId)) ops.push(patch('item', r.id, { undoneBy: operationId }), del('item', r.id));
    }
    return { label: '撤銷採購', ops };
  },
  /** 復原撤銷的採購：還原入庫、設備、帳目，清單項目再劃掉 */
  restorePurchase(s: SyncState, operationId: string): Mutation | string {
    const ops: OpDraft[] = [];
    for (const entity of [...PURCHASE_ENTITIES, 'item']) {
      for (const r of Object.values(s.entities[entity] ?? {}) as Array<{ id: string; isDeleted: boolean; operationId?: string; undoneBy?: string | null }>) {
        if (r.isDeleted && r.operationId === operationId && r.undoneBy === operationId) ops.push(restore(entity, r.id), patch(entity, r.id, { undoneBy: null }));
      }
    }
    if (!ops.length) return '找不到可以復原的採購';
    for (const r of liveRows<ShoppingRow & { undoneBy?: string | null }>(s, 'shopping')) if (r.undoneBy === operationId && r.status === 'Pending') ops.push(patch('shopping', r.id, { status: 'Bought', boughtBy: operationId, checked: false, undoneBy: null }));
    return { label: '復原採購', ops };
  },
  /**
   * 補效期：這次採購入庫的批次填上效期；物品沒有追蹤效期時一併開啟。
   * 回傳 revert 供提示列「復原」。
   */
  setPurchaseExpiry(s: SyncState, purchaseOp: string, itemId: string, date: string): (Mutation & { revert: Mutation }) | string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return '請輸入正確的日期';
    const item = getRow<ItemRow>(s, 'item', itemId);
    if (!item || item.trackingType !== 'Consumable') return '找不到這個物品，可能已被刪除';
    const batches = liveRows<TxRow>(s, 'transaction').filter((t) => t.operationId === purchaseOp && t.itemId === itemId && t.type === 'In').map((t) => getRow<{ id: string; expiryDate: string | null; expirySource: string | null }>(s, 'batch', t.batchId)).filter((b): b is { id: string; expiryDate: string | null; expirySource: string | null } => !!b);
    if (!batches.length) return '這次採購的入庫已被撤銷';
    const ops: OpDraft[] = batches.map((b) => patch('batch', b.id, { expiryDate: date, expirySource: 'Manual' }));
    const back: OpDraft[] = batches.map((b) => patch('batch', b.id, { expiryDate: b.expiryDate, expirySource: b.expirySource }));
    if (!item.trackExpiry) { ops.push(patch('item', item.id, { trackExpiry: true })); back.push(patch('item', item.id, { trackExpiry: false })); }
    return { label: `補「${item.name}」效期`, ops, revert: { label: '復原效期', ops: back } };
  },
  /**
   * 只記帳的品項：對應到物品並入庫（新建耗材或選現有物品），或標記「維持只記帳，以後不要問」。
   * 入庫帶這次採購的 operationId，撤銷整筆時一起撤銷。
   */
  mapPurchaseLine(
    s: SyncState,
    lineId: string,
    target: { kind: 'new'; name: string; baseUnit?: string } | { kind: 'existing'; itemId: string } | { kind: 'noStock' },
  ): (Mutation & { revert: Mutation; itemId?: string }) | string {
    const line = getRow<PurchaseLineRow & { noStock?: boolean }>(s, 'purchaseLine', lineId);
    if (!line) return '找不到這個品項，可能已被撤銷';
    if (target.kind === 'noStock') return { label: '維持只記帳', ops: [patch('purchaseLine', line.id, { noStock: true })], revert: { label: '復原', ops: [patch('purchaseLine', line.id, { noStock: false })] } };
    if (line.itemId) return '這個品項已經對應到物品';
    const p = liveRows<{ id: string; date: string; store: string; operationId: string }>(s, 'purchase').find((x) => x.id === line.purchaseId);
    if (!p) return '找不到這次採購，可能已被撤銷';
    const op = p.operationId;
    const ops: OpDraft[] = [];
    const back: OpDraft[] = [];
    let item: ItemRow | undefined;
    if (target.kind === 'new') {
      const name = target.name.trim();
      if (!name) return '請輸入物品名稱';
      if (name.length > 40) return '物品名稱最多 40 字';
      const baseUnit = (target.baseUnit ?? line.unit).trim() || '個';
      const c = inventoryMutations.createConsumable({ name, baseUnit, conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] });
      ops.push(...c.ops);
      back.push(del('item', c.ids!.itemId));
      item = { id: c.ids!.itemId, name, trackingType: 'Consumable', baseUnit, conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], note: null, isDeleted: false, updatedAt: '', createdAt: '' };
    } else {
      item = getRow<ItemRow>(s, 'item', target.itemId);
      if (!item) return '找不到這個物品，可能已被刪除';
    }
    // 單位不在物品的單位裡就用基本單位
    const unitOk = item.baseUnit === line.unit || item.conversions.some((c) => c.unitName === line.unit);
    const unit = unitOk ? line.unit : item.baseUnit;
    if (item.trackingType === 'Consumable') {
      const m = inventoryMutations.transaction(s, item, { type: 'In', quantity: line.quantity, unit, reason: p.store ? `${p.store} 採購` : '採購', operationId: op });
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
      for (const o of m.ops) if (o.kind === 'create') back.push(del(o.entity, o.entityId));
    } else {
      for (let i = 0; i < Math.max(1, Math.round(line.quantity)); i++) {
        const id = uuid();
        ops.push(create('asset', id, { itemId: item.id, locationId: item.defaultLocationId, serialNumber: null, purchaseDate: p.date, warrantyUntil: null, status: 'InUse', operationId: op }));
        back.push(del('asset', id));
      }
    }
    ops.push(patch('purchaseLine', line.id, { itemId: item.id, unit, noStock: false }));
    back.push(patch('purchaseLine', line.id, { itemId: null, unit: line.unit, noStock: line.noStock ?? false }));
    return { label: `「${line.freeText ?? item.name}」對應到「${item.name}」`, ops, revert: { label: '復原對應', ops: back }, itemId: item.id };
  },


  // ── 快速輸入 ──
  /** 綁定條碼到物品；unit 為掃一次代表的單位（例：1 串） */
  bindBarcode(barcode: string, itemId: string, unit: string, productName: string | null): Mutation {
    return { label: '綁定條碼', ops: [create('itemBarcode', barcodeId(barcode), { barcode: barcode.trim(), itemId, unit, productName })] };
  },
  unbindBarcode(id: string): Mutation {
    return { label: '解除條碼', ops: [del('itemBarcode', id)] };
  },
  restoreBarcode(id: string): Mutation {
    return { label: '復原條碼', ops: [restore('itemBarcode', id)] };
  },
  removeAlias(id: string): Mutation {
    return { label: '移除發票品名', ops: [del('productAlias', id)] };
  },
  restoreAlias(id: string): Mutation {
    return { label: '復原發票品名', ops: [restore('productAlias', id)] };
  },
  /**
   * 發票：以發票號碼去重；一次完成入庫、劃掉清單、家計簿支出（金額＝發票總額）；勾選記住的品名寫入對應。
   * 全部帶同一個 operationId，可整筆復原。
   */
  saveInvoice(
    s: SyncState,
    input: {
      invoice: InvoiceParsed; store: string; paymentMethod: string; ownerUserId: string | null; seal?: (f: EntryFields) => string;
      lines: Array<{
        name: string; quantity: number; unitPrice: number; itemId: string | null; unit: string; perUnit: number; remember: boolean; shoppingListItemId: string | null;
        /** 確認時一併新增的物品（同一個 operationId，撤銷整筆時一起撤銷） */
        newItem?: { name: string; baseUnit: string; conversions: ItemRow['conversions']; trackExpiry: boolean; defaultLocationId: string | null; tags: string[]; templateKey: string | null } | null;
      }>;
    },
    memberName: (id: string | null) => string,
  ): (Mutation & { operationId: string; purchaseId: string }) | string {
    const dup = findInvoice(s, input.invoice.number);
    if (dup) {
      const when = new Date(dup.createdAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return `這張發票已在 ${when} 由${memberName(dup.createdBy)}登錄過`;
    }
    // 新品項：先建立物品，再讓採購看得到它（入庫、記住對應）
    const itemOps: OpDraft[] = [];
    let state = s;
    const lines = [];
    for (const l of input.lines) {
      if (!l.newItem || l.itemId) { lines.push(l); continue; }
      const n = l.newItem;
      if (!n.name.trim()) return `「${l.name}」請輸入物品名稱`;
      if (!n.baseUnit.trim()) return `「${n.name.trim()}」請輸入單位`;
      const id = uuid();
      const fields = { name: n.name.trim(), trackingType: 'Consumable', baseUnit: n.baseUnit.trim(), conversions: n.conversions, safetyStock: null, trackExpiry: n.trackExpiry, defaultLocationId: n.defaultLocationId, tags: n.tags, note: null, icon: null, ...(n.templateKey ? { templateKey: n.templateKey } : {}) };
      itemOps.push(create('item', id, fields));
      state = { ...state, entities: { ...state.entities, item: { ...(state.entities.item ?? {}), [id]: { id, ...fields, isDeleted: false } as never } } };
      lines.push({ ...l, itemId: id, unit: n.baseUnit.trim() });
    }
    const m = inventoryMutations.purchase(state, {
      date: input.invoice.date, store: input.store, paymentMethod: input.paymentMethod, ownerUserId: input.ownerUserId, total: input.invoice.totalAmount, seal: input.seal,
      lines: lines.map((l) => ({
        itemId: l.itemId, freeText: l.itemId ? null : l.name, quantity: l.itemId ? l.quantity * l.perUnit : l.quantity, unit: l.itemId ? l.unit : '件',
        amount: Math.round(l.quantity * l.unitPrice), shoppingListItemId: l.shoppingListItemId, unplannedReason: l.shoppingListItemId ? null : 'Other', sourceName: l.name,
      })),
      source: 'Invoice',
    });
    if (typeof m === 'string') return m;
    const ops = [...itemOps.map((o) => ({ ...o, fields: { ...o.fields, operationId: m.operationId } })), ...m.ops];
    ops.push(create('invoice', invoiceId(input.invoice.number), { number: input.invoice.number, date: input.invoice.date, sellerId: input.invoice.sellerId, total: input.invoice.totalAmount, operationId: m.operationId }));
    for (const l of lines) {
      if (l.remember && l.itemId) ops.push(create('productAlias', aliasId(input.invoice.sellerId, l.name), { sellerId: input.invoice.sellerId, name: l.name, itemId: l.itemId, unit: l.unit, perUnit: l.perUnit, operationId: m.operationId }));
    }
    return { label: `登錄發票 ${input.invoice.number}`, ops, operationId: m.operationId, purchaseId: m.purchaseId, ids: { purchaseId: m.purchaseId } };
  },

  /** ＃107／＃108 助手確認卡的「復原」：把這次新增的資料軟刪除（不還原欄位修改，例如車輛里程） */
  undoCreates(m: Mutation): Mutation {
    return { label: `復原${m.label}`, ops: m.ops.filter((o) => o.kind === 'create').map((o) => del(o.entity, o.entityId)) };
  },


  // ── 親友圈（#95）：只記自家的標記與物主端借出狀態；對方家庭的內容不寫進紀錄 ──
  /** 把自家物品標記到親友圈（只發布名稱、狀態、備註；不含位置、價格） */
  markForCircle(s: SyncState, itemId: string, input: { mode: CircleMode; circles: string[]; note?: string | null }): Mutation | string {
    const item = getRow<ItemRow>(s, 'item', itemId);
    if (!item) return '找不到這個物品';
    if (!CIRCLE_MODES_READY.includes(input.mode)) return '這個分享方式還沒開放';
    if (!input.circles.length) return '請選擇至少一個親友圈';
    const note = input.note?.trim() ? input.note.trim().slice(0, 100) : null;
    const prev = s.entities.circleListing?.[itemId];
    const fields = { itemId, mode: input.mode, circles: [...new Set(input.circles)], note };
    const ops: OpDraft[] = prev?.isDeleted ? [restore('circleListing', itemId), patch('circleListing', itemId, fields)] : prev ? [patch('circleListing', itemId, fields)] : [create('circleListing', itemId, fields)];
    return { label: `分享「${item.name}」到親友圈`, ops };
  },
  unmarkCircle(s: SyncState, itemId: string): Mutation | string {
    if (!getRow(s, 'circleListing', itemId)) return '這個物品沒有分享到親友圈';
    const lent = liveRows<{ itemId: string; status: LoanStatus }>(s, 'circleLoan').some((l) => l.itemId === itemId && l.status === 'lent');
    if (lent) return '這個物品還借出中，歸還後才能停止分享';
    return { label: '停止分享到親友圈', ops: [del('circleListing', itemId)] };
  },
  /** 復原剛才的「分享到親友圈」（新標記） */
  undoCircleListing(itemId: string): Mutation {
    return { label: '復原分享到親友圈', ops: [del('circleListing', itemId)] };
  },
  restoreCircleListing(itemId: string): Mutation {
    return { label: '恢復分享到親友圈', ops: [restore('circleListing', itemId)] };
  },
  /**
   * 物主端處理借用申請（狀態以物主端為準）：同意、婉拒、借出（填預計歸還日）、歸還確認。
   * 申請者取消（cancel）也由物主端記一筆，讓雙方一致。id＝申請 id。
   */
  circleLoan(s: SyncState, input: { request: string; circle: string; itemId: string; borrower: string; borrowerNick: string; action: LoanAction; dueDate?: string | null }): Mutation | string {
    const item = getRow<ItemRow>(s, 'item', input.itemId);
    if (!item) return '找不到這個物品';
    if (!getRow(s, 'circleListing', input.itemId)) return '這個物品沒有分享到親友圈';
    const prev = getRow<{ status: LoanStatus; dueDate?: string | null }>(s, 'circleLoan', input.request);
    const next = nextLoanStatus(prev?.status ?? 'requested', input.action);
    if (!next) return '這個申請目前不能這樣處理';
    if (next === 'lent') {
      if (liveRows<{ id: string; itemId: string; status: LoanStatus }>(s, 'circleLoan').some((l) => l.itemId === input.itemId && l.status === 'lent' && l.id !== input.request)) return `「${item.name}」已經借出中`;
      if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return '預計歸還日格式不正確';
    }
    const at = new Date().toISOString();
    const dueDate = next === 'lent' ? input.dueDate ?? prev?.dueDate ?? null : prev?.dueDate ?? input.dueDate ?? null;
    const fields = { circle: input.circle, itemId: input.itemId, borrower: input.borrower, borrowerNick: input.borrowerNick.slice(0, 30), status: next, dueDate, updatedAt: at };
    const VERB: Record<LoanStatus, string> = { requested: '收到申請', approved: '同意借用', declined: '婉拒借用', lent: '借出', returned: '確認歸還', cancelled: '申請已取消' };
    return { label: `${VERB[next]}「${item.name}」`, ops: [prev ? patch('circleLoan', input.request, fields) : create('circleLoan', input.request, { ...fields, at })] };
  },
};
