import { addDays, allocateUse, inspectionDueFromMonth, inspectionMonthEnd, nextInspectionDue, validateInspectionEvery, validateInspectionMonth, checkModuleToggle, isValidCarrier, ITEM_TEMPLATES, MODULE_REGISTRY, toBase, type ModuleKey, type OpDraft } from '@home/shared';
import * as Crypto from 'expo-crypto';
import { AssetEventRow, AssetRow, batchViews, ItemRow, ScheduleRow, TxRow } from './inventory';
import { autoShoppingDraft, hasPendingShopping, type EntryFields, type EntryView, type PurchaseLineRow, type ShoppingRow } from './ledger';
import { aliasId, barcodeId, findInvoice, invoiceId } from './scan';
import type { PurchaseSource } from './purchases';
import type { InvoiceParsed, PlanEventLike, Remind, ShoppingScope, SourceRef, TripRemind } from '@home/shared';
import { tripRemindFields, tripTitle, weekdayOf } from '@home/shared';
import { addDays as addDaysIso, NEEDS_ODOMETER, RECORD_LABEL, validatePlan, validateOdometer, validateRecord, type RecordType, type VehicleKind } from '@home/shared';
import { allBookings, vehiclesToMigrate, type BookingNoteRow, type BookingRow, type ClaimRow, type PolicyRow, type ServiceItemRow, type VehicleRecordRow, type VehicleRow } from './vehicle';
import { checkBooking, formatSlot, installmentsFor, legacyVehicleDrafts, monthsFrom, POLICY_KIND_LABEL, renewalDraft, validateMadeMonth, validatePolicy, VEHICLE_SCHEMA, type BookingKind, type BillFrequency, type ClaimStatus, type PayPlan, type PolicyLike } from '@home/shared';
import type { DeviceClaim, DeviceIdentity, HouseholdKeyGrant, KeySharePlan, PersonalKeyGrant, PersonalKeyProof } from '@home/shared';
import { isShareableService, keyShareGrantId, HOUSEHOLD_RULE_ID, normalizeHouseholdRule, type HouseholdSecurityRule } from '@home/shared';
import type { Audience, Delivery, NotifyCategory, NotifySettings, NotifyState, NotifyStateRow, Role } from '@home/shared';
import { getRow, liveRows, SyncState } from './sync';
import { CIRCLE_MODES_READY, nextLoanStatus, type CircleMode, type LoanAction, type LoanStatus } from '@home/shared';
import { cleanContact, validateContact, type ContactFields } from '@home/shared';
import { CONTACT_FIELDS, memberContactId, type ContactRow } from './contacts';
import { canSeeThread, isDirect, messageReadId, validateMessage, type MessageLink, type MessageSeal } from '@home/shared';
import { billPaymentId, billPeriodLabel, RETIRED_LABEL, validateBill, type BillLike, type VehicleRetired, type VehicleUse } from '@home/shared';
import { pickBillFields, type BillFields, type PaymentFields } from './bills';
import { validateDish, type Dish } from '@home/shared';
import { MEAL_LABEL, MEAL_STATUS_LABEL, todayTaipei, roundOpen, roundReplyId, validateRound, validateRoundReply, type MealRoundLike, type RoundKind, type RoundReplyLike, mealCheckId, mealReplyState, normalizeMealSettings, validateHabit, validateMealReply, validateMealSettings, type Meal, type MealCheckLike, type MealHabitLike, type MealHabitRule, type MealSettings, type MealStatus } from '@home/shared';
import { MEAL_SETTINGS_ID, mealSettingsOf } from './meals';
import { validateAnniversary, type AnniversaryLike } from '@home/shared';
import { checkPet, checkPetLock, checkPetWalk, normalizePet, PET_CARE_DAILY_CAP, PET_CARE_KINDS, PET_FOODS, petDays, type PetCareKind, type PetFam, type PetParts, type PetScene } from '@home/shared';
import { petCares, petViews, petVitalsOf, taipeiDate, type PetRow } from '../modules/pet/data';
import { adoptedEvent, canNudge, pollDeadlineAt, pollState, pollVoteId, validatePoll, validateVote, type PollAnswer, type PollLike, type PollVoteLike } from '@home/shared';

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
const patch_ = patch;
const del = (entity: string, entityId: string): OpDraft => ({ entity, entityId, kind: 'delete' });
const restore = (entity: string, entityId: string): OpDraft => ({ entity, entityId, kind: 'restore' });

type TxType = 'In' | 'Use' | 'Discard' | 'Adjust';
const VERB: Record<TxType, string> = { In: '入庫', Use: '用掉', Discard: '丟棄', Adjust: '調整' };
/** 一次採購會建立的資料（同一個 operationId） */
const PURCHASE_ENTITIES = ['purchase', 'purchaseLine', 'ledgerEntry', 'batch', 'transaction', 'asset', 'invoice', 'productAlias', 'itemBarcode', 'planCompletion'];

/** 個人帳金鑰封裝：配對轉交（版本 1）id＝成員:裝置；輪換的另加版本，舊版不會被蓋掉 */
// #59：p256 封裝（收件裝置有硬體身分金鑰）另加 :p256，不蓋掉同一台的 X25519 封裝
const grantOp = (g: PersonalKeyGrant): OpDraft => create('personalKeyGrant', `${g.version && g.version > 1 ? `${g.member}:${g.recipient}:v${g.version}` : `${g.member}:${g.recipient}`}${g.alg === 'p256' ? ':p256' : ''}`, { member: g.member, recipient: g.recipient, publicKey: g.publicKey, sealed: g.sealed, ...(g.version && g.version > 1 ? { version: g.version } : {}), ...(g.alg === 'p256' ? { alg: g.alg, agree: g.agree } : {}) });

/**
 * 調查的管理動作（延長、結束、採用、提醒、刪除）只有發起人或管理者能做（#80 ②）：
 * 發起人看 poll 紀錄的作者（createdBy），管理者看成員紀錄；沒有伺服器可擋，驗證在這裡。
 */
export function pollManagerError(s: SyncState, pollId: string, me: string | null): string | null {
  const row = getRow<{ createdBy?: string | null }>(s, 'poll', pollId);
  if (!row) return '找不到這個調查';
  if (!me) return '只有發起人或管理者可以操作';
  if (row.createdBy === me || getRow<{ role?: string }>(s, 'member', me)?.role === 'Admin') return null;
  return '只有發起人或管理者可以操作';
}

export const mutations = {
  // ── 家庭 ──
  createHousehold(input: { name: string; memberId: string; displayName: string; modules: ModuleKey[]; spaces: string[]; items: string[]; devices: Record<string, string> }): Mutation & { householdId: string } {
    const householdId = uuid();
    const ops: OpDraft[] = [
      create('household', householdId, { name: input.name.trim() }),
      create('member', input.memberId, { displayName: input.displayName.trim(), role: 'Admin', devices: input.devices }),
      create('onboarding', input.memberId, { done: ['household'], hidden: false }),
    ];
    // 至少保留一個模組：都沒選時開啟居家倉管
    const chosen = MODULE_REGISTRY.some((m) => !m.comingSoon && input.modules.includes(m.key)) ? input.modules : (['inventory'] as ModuleKey[]);
    for (const m of MODULE_REGISTRY) {
      ops.push(create('module', m.key, { key: m.key, isEnabled: m.required || (!m.comingSoon && chosen.includes(m.key)), sortOrder: m.sortOrder }));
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
  /** 模組開關：停用只隱藏入口、不刪資料；家庭至少保留一個模組 */
  toggleModule(s: SyncState, key: string, isEnabled: boolean): Mutation | string {
    const enabled = liveRows<{ key: string; isEnabled: boolean }>(s, 'module').filter((m) => m.isEnabled).map((m) => m.key);
    const err = checkModuleToggle(key, isEnabled, enabled);
    if (err) return err;
    return { label: '模組開關', ops: [getRow(s, 'module', key) ? patch('module', key, { isEnabled }) : create('module', key, { key, isEnabled, sortOrder: MODULE_REGISTRY.find((m) => m.key === key)?.sortOrder ?? 99 })] };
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
    const ops: OpDraft[] = [patch('item', item.id, fields)];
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
    const m = mutations.transaction(s, item, { type: 'Use', quantity, unit: item.baseUnit, reason: '用完補登', occurredOn: input.date });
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
  ): Mutation | string {
    const id = uuid();
    if (input.replacedByItemId && input.replacedByItemId === asset.itemId) return '不能替換成自己';
    const ops: OpDraft[] = [create('assetEvent', id, {
      assetId: asset.id, type: input.type, eventDate: input.eventDate, description: input.description, cost: input.cost ?? null, income: null, sourceMessageId: null,
      ...((input.type === 'Dispose' || input.type === 'Sell') && input.replacedByItemId ? { replacedByItemId: input.replacedByItemId } : {}),
    })];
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
    // 設備花費（保養、維修）同步記入家計簿「居家維護」
    let entryId: string | undefined;
    if (input.cost && input.cost > 0 && (input.type === 'Repair' || input.type === 'Maintenance' || input.type === 'ConsumableReplace')) {
      entryId = uuid();
      const name = getRow<ItemRow>(s, 'item', asset.itemId)?.name ?? '設備';
      ops.push(entryOp(entryId, { type: 'Expense', amount: input.cost, date: input.eventDate, category: 'home', paymentMethod: 'Cash', note: `${name} ${input.type === 'Repair' ? '維修' : '保養'}${input.description ? `・${input.description}` : ''}`, source: 'Repair', sourceRefId: id }, null, undefined, id));
    }
    return { label: '新增設備紀錄', ops, ids: entryId ? { id, entryId } : { id } };
  },
  /** 丟棄或轉賣後恢復使用：狀態改回使用中，最近一筆丟棄／轉賣紀錄隱藏 */
  reinstateAsset(s: SyncState, asset: AssetRow): Mutation | string {
    if (asset.status !== 'Disposed' && asset.status !== 'Sold') return '這個設備還在使用中';
    const last = liveRows<AssetEventRow>(s, 'assetEvent').filter((e) => e.assetId === asset.id && (e.type === 'Dispose' || e.type === 'Sell')).sort((a, b) => (a.eventDate === b.eventDate ? (a.createdAt < b.createdAt ? 1 : -1) : a.eventDate < b.eventDate ? 1 : -1))[0];
    return { label: '恢復使用', ops: [patch('asset', asset.id, { status: 'InUse' }), ...(last ? [del('assetEvent', last.id)] : [])] };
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
        const m = mutations.transaction(s, item, { type: 'In', quantity: l.quantity, unit: l.unit, expiryDate: l.expiryDate ?? null, reason: input.store ? `${input.store} 採購` : '採購', operationId: op });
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
      const c = mutations.createConsumable({ name, baseUnit, conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] });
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
      const m = mutations.transaction(s, item, { type: 'In', quantity: line.quantity, unit, reason: p.store ? `${p.store} 採購` : '採購', operationId: op });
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
    const m = mutations.purchase(state, {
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

  // ── 家庭計劃 ──
  savePlan(existing: PlanEventLike | null, fields: Omit<PlanEventLike, 'id'>): Mutation | string {
    const err = validatePlan(fields);
    if (err) return err;
    const f = { ...fields, title: fields.title.trim(), endDate: fields.endDate && fields.endDate !== fields.startDate ? fields.endDate : null, startTime: fields.allDay ? null : fields.startTime };
    if (existing) return { label: '更新計劃', ops: [patch('planEvent', existing.id, f)] };
    const id = uuid();
    return { label: `新增「${f.title}」`, ops: [create('planEvent', id, f)], ids: { id } };
  },
  /**
   * 預約採購（#37）：在家庭計劃建立一個待辦，來源記成採購清單（SourceRef）；
   * 待辦內容即時顯示清單，完成採購時一起打勾，每週重複則排下一次。
   */
  scheduleShopping(input: { date: string | null; remind: TripRemind; assignee: string | null; scope: ShoppingScope; weekly: boolean; today: string }): Mutation | string {
    if (!input.date) return '請選擇日期';
    if (input.date < input.today) return '日期不能早於今天';
    const title = input.weekly ? `每週${'日一二三四五六'[weekdayOf(input.date)]}採購` : tripTitle(input.date, input.today);
    const fields: Omit<PlanEventLike, 'id'> = {
      kind: 'Todo', title, startDate: input.date, endDate: null, ...tripRemindFields(input.remind), repeat: input.weekly ? 'Weekly' : 'None',
      assignees: input.assignee ? [input.assignee] : [], source: { module: 'inventory', kind: 'shopping', id: null, label: '採購清單' }, shoppingScope: input.scope,
    };
    const id = uuid();
    return { label: `預約「${title}」`, ops: [create('planEvent', id, fields)], ids: { id } };
  },
  /**
   * 從其他模組轉成待辦（保養、保固、驗車…）：記下來源，待辦可點回去；
   * 同一個來源還有未完成的待辦時不重複建立。
   */
  linkTodo(s: SyncState, input: { title: string; date: string; source: SourceRef; assignee: string | null; remind: Remind }): Mutation | string {
    const exists = liveRows<PlanEventLike>(s, 'planEvent').find((e) => e.kind === 'Todo' && e.source?.kind === input.source.kind && e.source.id === input.source.id && !getRow(s, 'planCompletion', `${e.id}:${e.startDate}`));
    if (exists) return `「${exists.title}」已在待辦裡`;
    const m = mutations.savePlan(null, { kind: 'Todo', title: input.title, startDate: input.date, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: input.remind, assignees: input.assignee ? [input.assignee] : [], source: input.source });
    if (typeof m === 'string') return m;
    return { ...m, label: `轉成待辦「${input.title.trim()}」` };
  },
  /** 行程要準備的東西加進採購清單（已在清單上的略過）；來源記成這個行程 */
  prepToShopping(s: SyncState, e: PlanEventLike): (Mutation & { undo: Mutation }) | string {
    const names = e.prep ?? [];
    if (!names.length) return '這個行程還沒有要準備的東西';
    const pending = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending');
    const items = liveRows<ItemRow>(s, 'item');
    const ops: OpDraft[] = [];
    for (const name of names) {
      const item = items.find((i) => i.name === name);
      if (pending.some((r) => (item ? r.itemId === item.id : r.name === name))) continue;
      ops.push(create('shopping', uuid(), { itemId: item?.id ?? null, name, quantity: 1, unit: item?.baseUnit ?? '個', source: 'Manual', status: 'Pending', checked: false, sourceRef: { module: 'plans', kind: 'planEvent', id: e.id, label: e.title } }));
    }
    if (!ops.length) return '要準備的東西都已在採購清單上';
    return { label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => del('shopping', o.entityId)) } };
  },
  /**
   * 生活資訊（#46）雨天改期：不重複的行程／待辦整筆改到 to（多天行程一起平移）；
   * 重複項只改這一次（略過這次＋在 to 建一筆不重複的），可復原。
   */
  reschedulePlan(e: PlanEventLike, occurrence: string, to: string): (Mutation & { undo: Mutation }) | string {
    if (to === occurrence) return '日期沒有變';
    const { id: _id, ...fields } = e;
    const shift = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${occurrence}T00:00:00Z`)) / 86400000);
    if (e.repeat === 'None') {
      const m = mutations.savePlan(e, { ...fields, startDate: addDaysIso(e.startDate, shift), endDate: e.endDate ? addDaysIso(e.endDate, shift) : null });
      if (typeof m === 'string') return m;
      return { ...m, label: `「${e.title}」改到 ${to.slice(5).replace('-', '/')}`, undo: { label: '復原改期', ops: [patch('planEvent', e.id, { startDate: e.startDate, endDate: e.endDate })] } };
    }
    const copy = mutations.savePlan(null, { ...fields, startDate: to, endDate: null, repeat: 'None' });
    if (typeof copy === 'string') return copy;
    const skip = mutations.skipOccurrence(e.id, occurrence);
    return {
      label: `「${e.title}」這次改到 ${to.slice(5).replace('-', '/')}`, ops: [...skip.ops, ...copy.ops], ids: copy.ids,
      undo: { label: '復原改期', ops: [...mutations.unskipOccurrence(e.id, occurrence).ops, del('planEvent', copy.ids!.id)] },
    };
  },
  /** 生活資訊（#46）雨天把車輛預約整段平移到另一天（沿用重疊檢查） */
  rescheduleBooking(s: SyncState, b: BookingRow, to: string, names: { member: (id: string) => string; vehicle: (id: string) => string }): (Mutation & { undo: Mutation }) | string {
    const from = b.start.slice(0, 10);
    const shift = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
    const end = `${addDaysIso(b.end.slice(0, 10), shift)}${b.end.slice(10)}`;
    const start = `${to}${b.start.slice(10)}`;
    // 不經 saveBooking：只改時段，備註保持不動
    const r = checkBooking(allBookings(s), { id: b.id, vehicleId: b.vehicleId, memberId: b.memberId, kind: b.kind, start, end }, names.member, names.vehicle);
    if (r) return r.suggestion ? `${r.error}；下一個可用：${formatSlot(r.suggestion)}` : r.error;
    return { ops: [patch('vehicleBooking', b.id, { start, end })], label: `預約改到 ${to.slice(5).replace('-', '/')}`, undo: { label: '復原改期', ops: [patch('vehicleBooking', b.id, { start: b.start, end: b.end })] } };
  },
  /** 刪除整個項目（含所有重複） */
  deletePlan(id: string): Mutation {
    return { label: '刪除計劃', ops: [del('planEvent', id)] };
  },
  restorePlan(id: string): Mutation {
    return { label: '復原計劃', ops: [restore('planEvent', id)] };
  },
  /** 只刪這一次（重複項） */
  skipOccurrence(eventId: string, date: string): Mutation {
    return { label: '刪除這一次', ops: [create('planException', `${eventId}:${date}`, { eventId, date })] };
  },
  unskipOccurrence(eventId: string, date: string): Mutation {
    return { label: '復原這一次', ops: [del('planException', `${eventId}:${date}`)] };
  },
  /** 完成待辦的某一次（重複待辦逐次完成，下一次自動出現） */
  completeTodo(eventId: string, date: string, memberId: string | null): Mutation {
    return { label: '完成待辦', ops: [create('planCompletion', `${eventId}:${date}`, { eventId, date, completedBy: memberId })] };
  },
  uncompleteTodo(eventId: string, date: string): Mutation {
    return { label: '取消完成', ops: [del('planCompletion', `${eventId}:${date}`)] };
  },
  /** 延到明天：不重複的改日期；重複的跳過這次並新增明天的一次性待辦 */
  postponeTodo(e: PlanEventLike, occurrence: string, today: string): Mutation {
    const tomorrow = addDaysIso(occurrence < today ? today : occurrence, 1);
    if (e.repeat === 'None') return { label: '延到明天', ops: [patch('planEvent', e.id, { startDate: tomorrow })] };
    return {
      label: '延到明天',
      ops: [
        create('planException', `${e.id}:${occurrence}`, { eventId: e.id, date: occurrence }),
        create('planEvent', uuid(), { kind: 'Todo', title: e.title, startDate: tomorrow, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: e.remind, assignees: e.assignees }),
      ],
    };
  },
  // ── 家庭訊息（issue 104-A）──
  /**
   * 傳訊息：全家的文字寫在紀錄裡（外層家庭金鑰加密）；私訊只寫逐裝置封裝（seals，由 session.sealDirect 產生），不寫明文。
   * 只能用自己的身分、只能傳到自己看得到的對話。
   */
  sendMessage(input: { id: string; thread: string; text: string; link: MessageLink | null; seals?: Record<string, MessageSeal> | null; fromPub?: string | null }, me: { member: string; deviceId: string } | null, nowMs: number): Mutation | string {
    if (!me) return '請先加入家庭';
    if (!canSeeThread(input.thread, me.member)) return '只能傳到自己的對話';
    const err = validateMessage(input.text, input.link);
    if (err) return err;
    const direct = isDirect(input.thread);
    if (direct && (!input.seals || !Object.keys(input.seals).length || !input.fromPub)) return '私訊沒有加密，沒有送出';
    const fields = direct
      ? { thread: input.thread, from: me.member, fromDevice: me.deviceId, fromPub: input.fromPub, text: null, link: null, seals: input.seals, sentAt: nowMs }
      : { thread: input.thread, from: me.member, fromDevice: me.deviceId, fromPub: null, text: input.text.trim(), link: input.link, seals: null, sentAt: nowMs };
    return { label: '傳訊息', ops: [create('message', input.id, fields)], ids: { id: input.id } };
  },
  /** 收回自己的訊息（軟刪除，可復原） */
  retractMessage(m: { id: string; from: string }, me: string | null): (Mutation & { undo: Mutation }) | string {
    if (!me || m.from !== me) return '只能收回自己的訊息';
    return { label: '收回訊息', ops: [del('message', m.id)], undo: { label: '復原訊息', ops: [restore('message', m.id)] } };
  },
  /** 已讀：記到這個時間（只往後推，只改自己的） */
  markThreadRead(s: SyncState, thread: string, me: string | null, readAt: number): Mutation | null {
    if (!me || !canSeeThread(thread, me) || !(readAt > 0)) return null;
    const id = messageReadId(thread, me);
    const prev = getRow<{ readAt?: number }>(s, 'messageRead', id);
    if (prev && (prev.readAt ?? 0) >= readAt) return null;
    return { label: '已讀', ops: [create('messageRead', id, { thread, member: me, readAt })] };
  },

  // ── 用餐確認（#80 ①）──
  /**
   * 回覆用餐：每人每餐一筆（id＝日期:餐:成員），只覆寫自己的；截止後當天仍可改（記 afterCutoff，通知掌廚者），過了那天不能回覆。
   * me＝目前這台裝置的成員，只能回覆自己的。回傳 undo：還原成之前的回覆，或刪除（原本沒回覆）。
   */
  replyMeal(s: SyncState, input: { date: string; meal: Meal; memberId: string; status: MealStatus; arriveAt?: string | null; note?: string | null }, nowMs: number, today: string, me: string | null): (Mutation & { undo: Mutation }) | string {
    // 每人只回覆自己的（沒有伺服器可擋，驗證在這裡）
    if (!me || input.memberId !== me) return '只能回覆自己的用餐';
    const settings = mealSettingsOf(s);
    const state = mealReplyState(input.date, settings, nowMs, today, input.meal);
    if (state === 'closed') return '已經過了那一餐，不能再回覆';
    const err = validateMealReply({ status: input.status, arriveAt: input.arriveAt ?? null });
    if (err) return err;
    const id = mealCheckId(input.date, input.meal, input.memberId);
    const prev = getRow<MealCheckLike>(s, 'mealCheck', id);
    const fields = { date: input.date, meal: input.meal, memberId: input.memberId, status: input.status, arriveAt: input.status === 'Late' ? input.arriveAt ?? null : null, note: input.note?.trim() || null, afterCutoff: state === 'afterCutoff' && (!prev || prev.status !== input.status || prev.arriveAt !== (input.arriveAt ?? null)), repliedAt: nowMs };
    const undo: Mutation = prev
      ? { label: '復原用餐回覆', ops: [create('mealCheck', id, { date: prev.date, meal: prev.meal, memberId: prev.memberId, status: prev.status, arriveAt: prev.arriveAt ?? null, note: prev.note ?? null, afterCutoff: prev.afterCutoff ?? false, repliedAt: prev.repliedAt ?? nowMs })] }
      : { label: '復原用餐回覆', ops: [del('mealCheck', id)] };
    return { label: `${MEAL_LABEL[input.meal]}${MEAL_STATUS_LABEL[input.status]}`, ops: [create('mealCheck', id, fields)], undo };
  },
  saveMealSettings(s: SyncState, fields: Partial<MealSettings>): (Mutation & { undo: Mutation }) | string {
    const prev = mealSettingsOf(s);
    const next = normalizeMealSettings({ ...prev, ...fields });
    const err = validateMealSettings(next);
    if (err) return err;
    return { label: '更新用餐設定', ops: [create('mealSettings', MEAL_SETTINGS_ID, { ...next })], undo: { label: '復原用餐設定', ops: [create('mealSettings', MEAL_SETTINGS_ID, { ...prev })] } };
  },
  /** 每人的用餐習慣（依星期幾）；只能改自己的（管理者可改別人） */
  saveMealHabit(s: SyncState, memberId: string, rules: MealHabitRule[]): (Mutation & { undo: Mutation }) | string {
    const err = validateHabit(rules);
    if (err) return err;
    const prev = getRow<MealHabitLike>(s, 'mealHabit', memberId);
    const clean = rules.map((r) => ({ weekday: r.weekday, meal: r.meal, status: r.status, arriveAt: r.status === 'Late' ? r.arriveAt ?? null : null })).sort((a, b) => a.weekday - b.weekday || (a.meal < b.meal ? -1 : 1));
    return {
      label: '更新用餐習慣', ops: [create('mealHabit', memberId, { memberId, rules: clean })],
      undo: { label: '復原用餐習慣', ops: [prev ? create('mealHabit', memberId, { memberId, rules: prev.rules }) : del('mealHabit', memberId)] },
    };
  },
  // ── 晚餐轉盤：我的菜色、缺的加採購、煮好了用掉材料（#65）──
  /** 新增或修改我的菜色（家庭共用）；從內建複製時帶 from */
  saveDish(existing: Dish | null, fields: Omit<Dish, 'id'>): (Mutation & { dishId: string; undo: Mutation }) | string {
    const err = validateDish(fields);
    if (err) return err;
    const clean = {
      name: fields.name.trim(), cat: fields.cat, serves: fields.serves, tags: fields.tags.filter((t) => typeof t === 'string').slice(0, 5),
      ingredients: fields.ingredients.map((i) => ({ name: i.name.trim(), qty: i.qty, unit: i.unit.trim(), seasoning: i.seasoning ?? null })),
      from: fields.from ?? null, ai: !!fields.ai,
    };
    if (existing && !existing.id.startsWith('builtin:')) {
      const { id: _id, ...prev } = existing;
      return { label: `更新「${clean.name}」`, dishId: existing.id, ops: [create('dish', existing.id, clean)], undo: { label: '復原菜色', ops: [create('dish', existing.id, { ...prev })] } };
    }
    const dishId = uuid();
    return { label: `加入我的菜色「${clean.name}」`, dishId, ops: [create('dish', dishId, clean)], undo: { label: '復原菜色', ops: [del('dish', dishId)] } };
  },
  deleteDish(id: string): Mutation {
    return { label: '刪除菜色', ops: [del('dish', id)] };
  },
  restoreDish(id: string): Mutation {
    return { label: '復原菜色', ops: [restore('dish', id)] };
  },
  /** 缺的材料加採購（已在清單上的略過）；lines 由使用者確認過數量 */
  dinnerShopping(s: SyncState, dishName: string, lines: Array<{ itemId: string | null; name: string; quantity: number; unit: string }>): (Mutation & { undo: Mutation }) | string {
    const pending = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending');
    const ops: OpDraft[] = [];
    for (const l of lines) {
      if (!(l.quantity > 0) || !l.name.trim()) continue;
      if (pending.some((r) => (l.itemId ? r.itemId === l.itemId : r.name === l.name.trim()))) continue;
      ops.push(create('shopping', uuid(), { itemId: l.itemId, name: l.name.trim(), quantity: l.quantity, unit: l.unit, source: 'Manual', status: 'Pending', checked: false, sourceRef: { module: 'tools', kind: 'dish', id: dishName, label: dishName } }));
    }
    if (!ops.length) return '缺的材料都已在採購清單上';
    return { label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => del('shopping', o.entityId)) } };
  },
  /**
   * 煮好了，用掉材料：多樣材料一起扣庫存（FEFO），同一個 operationId；復原用 undoTransaction(txId) 一起撤銷。
   * lines 的數量由使用者確認過（可改）；庫存不足的那樣直接回傳錯誤，不部分寫入。
   */
  cookDish(s: SyncState, dishName: string, lines: Array<{ itemId: string; quantity: number; unit: string }>): (Mutation & { txId: string }) | string {
    // 同一物品出現在多樣材料：先換成基本單位合併，避免重複分配同一批
    const merged = new Map<string, number>();
    for (const l of lines) {
      if (!(l.quantity > 0)) continue;
      const item = getRow<ItemRow>(s, 'item', l.itemId);
      if (!item) return '找不到物品';
      const q = toBase(l.quantity, item.baseUnit, item.conversions, l.unit);
      if (q == null) return `「${item.name}」沒有「${l.unit}」這個單位`;
      merged.set(item.id, (merged.get(item.id) ?? 0) + q);
    }
    const use = [...merged];
    if (!use.length) return '沒有要扣的材料';
    const operationId = uuid();
    const ops: OpDraft[] = [];
    let txId: string | null = null;
    for (const [itemId, q] of use) {
      const item = getRow<ItemRow>(s, 'item', itemId)!;
      const m = mutations.transaction(s, item, { type: 'Use', quantity: Math.round(q * 1000) / 1000, unit: item.baseUnit, reason: `煮${dishName}`, operationId });
      if (typeof m === 'string') return `「${item.name}」${m}`;
      txId = txId ?? m.txId;
      ops.push(...m.ops);
    }
    return { label: `煮好${dishName}，用掉 ${use.length} 樣材料`, txId: txId!, ops };
  },
  // ── 臨時統計（飲料、宵夜）──
  /** 發起臨時統計（任何成員）；發起人＝建立紀錄的作者（createdBy，同調查） */
  createRound(input: { kind: RoundKind; title: string; date: string; deadline: string; note?: string | null }, me: string | null, nowMs: number = Date.now()): (Mutation & { roundId: string; undo: Mutation }) | string {
    if (!me) return '請先加入家庭';
    const err = validateRound(input);
    if (err) return err;
    if (!roundOpen({ date: input.date, deadline: input.deadline }, nowMs, todayTaipei(new Date(nowMs)))) return '截止時間已經過了';
    const roundId = uuid();
    const fields: Omit<MealRoundLike, 'id' | 'createdBy'> & Record<string, unknown> = { kind: input.kind, title: input.title.trim(), date: input.date, deadline: input.deadline, note: input.note?.trim() || null, closed: false, startedAt: nowMs };
    return { label: `發起${input.title.trim()}`, ops: [create('mealRound', roundId, fields)], roundId, undo: { label: '復原統計', ops: [del('mealRound', roundId)] } };
  },
  /** 回覆臨時統計：只改自己的；截止或結束後不能回覆 */
  replyRound(s: SyncState, input: { roundId: string; want: boolean; item?: string | null; qty?: number }, nowMs: number, today: string, me: string | null): (Mutation & { undo: Mutation }) | string {
    if (!me) return '請先加入家庭';
    const round = getRow<MealRoundLike>(s, 'mealRound', input.roundId);
    if (!round) return '找不到這個統計';
    if (!roundOpen(round, nowMs, today)) return '已經截止，不能再回覆';
    const err = validateRoundReply(input);
    if (err) return err;
    const id = roundReplyId(input.roundId, me);
    const prev = getRow<RoundReplyLike>(s, 'mealRoundReply', id);
    const fields: RoundReplyLike = { roundId: input.roundId, memberId: me, want: input.want, item: input.want ? input.item?.trim() || null : null, qty: input.want ? input.qty ?? 1 : 0, repliedAt: nowMs };
    const undo: Mutation = prev
      ? { label: '復原回覆', ops: [create('mealRoundReply', id, { roundId: prev.roundId, memberId: prev.memberId, want: prev.want, item: prev.item ?? null, qty: prev.qty ?? 0, repliedAt: prev.repliedAt ?? nowMs })] }
      : { label: '復原回覆', ops: [del('mealRoundReply', id)] };
    return { label: input.want ? '回覆要' : '回覆不要', ops: [create('mealRoundReply', id, { ...fields })], undo };
  },
  /** 提前結束或重新開放（發起人或管理者） */
  closeRound(s: SyncState, roundId: string, closed: boolean, me: { id: string; role: string } | null): Mutation | string {
    const round = getRow<MealRoundLike>(s, 'mealRound', roundId);
    if (!round) return '找不到這個統計';
    if (!me || (round.createdBy !== me.id && me.role !== 'Admin')) return '只有發起人或管理者可以結束';
    return { label: closed ? '結束統計' : '重新開放統計', ops: [patch('mealRound', roundId, { closed })] };
  },
  /** 刪除臨時統計（軟刪除，發起人或管理者） */
  deleteRound(s: SyncState, roundId: string, me: { id: string; role: string } | null): Mutation | string {
    const round = getRow<MealRoundLike>(s, 'mealRound', roundId);
    if (!round) return '找不到這個統計';
    if (!me || (round.createdBy !== me.id && me.role !== 'Admin')) return '只有發起人或管理者可以刪除';
    return { label: '刪除統計', ops: [del('mealRound', roundId)] };
  },
  restoreRound(roundId: string): Mutation {
    return { label: '復原統計', ops: [restore('mealRound', roundId)] };
  },
  // ── 出席意願調查（#80 ②）──
  /** 發起調查（建立後只能延長、結束、採用；選項不再修改，避免已投的票對不上）；發起人＝建立紀錄的作者 */
  createPoll(input: { title: string; options: Array<{ label: string; date?: string | null; time?: string | null }>; multi: boolean; allowMaybe: boolean; allowGuests: boolean; deadline: string; note?: string | null }, nowMs: number): Mutation | string {
    const options = input.options.filter((o) => o.label.trim() || o.date).map((o, i) => ({ id: `o${i + 1}`, label: o.label.trim(), date: o.date || null, time: o.time || null }));
    const fields = { title: input.title.trim(), options, multi: input.multi, allowMaybe: input.allowMaybe, allowGuests: input.allowGuests, deadline: input.deadline, status: 'Open' as const, note: input.note?.trim() || null };
    // 發起人＝建立紀錄的作者（row.createdBy）
    const err = validatePoll(fields, nowMs);
    if (err) return err;
    const id = uuid();
    return { label: `發起調查「${fields.title}」`, ops: [create('poll', id, fields)], ids: { id } };
  },
  /** 回覆（每人一筆，只改自己的）；截止後不能改 */
  votePoll(s: SyncState, poll: PollLike, input: { memberId: string; answer: PollAnswer; choices: string[]; guests: number; note?: string | null }, nowMs: number): (Mutation & { undo: Mutation }) | string {
    const v = { answer: input.answer, choices: input.answer === 'No' ? [] : input.choices, guests: input.answer === 'No' ? 0 : input.guests };
    const err = validateVote(poll, v, nowMs);
    if (err) return err;
    const id = pollVoteId(poll.id, input.memberId);
    const prev = getRow<PollVoteLike>(s, 'pollVote', id);
    return {
      label: `回覆「${poll.title}」`, ops: [create('pollVote', id, { pollId: poll.id, memberId: input.memberId, ...v, note: input.note?.trim() || null })],
      undo: { label: '復原回覆', ops: [prev ? create('pollVote', id, { pollId: prev.pollId, memberId: prev.memberId, answer: prev.answer, choices: prev.choices, guests: prev.guests, note: prev.note ?? null }) : del('pollVote', id)] },
    };
  },
  /** 延長截止（已結束的也可以重新開放）；只有發起人或管理者 */
  extendPoll(s: SyncState, poll: PollLike, deadline: string, nowMs: number, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (poll.status === 'Adopted') return '已採用的調查不能延長';
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(deadline)) return '請選擇截止時間';
    if (pollDeadlineAt(deadline) <= nowMs) return '截止時間要晚於現在';
    return { label: '延長截止', ops: [patch('poll', poll.id, { deadline, status: 'Open' })], undo: { label: '復原截止時間', ops: [patch('poll', poll.id, { deadline: poll.deadline, status: poll.status })] } };
  },
  /** 提前結束；只有發起人或管理者 */
  closePoll(s: SyncState, poll: PollLike, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (poll.status !== 'Open') return '調查已結束';
    return { label: '結束調查', ops: [patch('poll', poll.id, { status: 'Closed' })], undo: { label: '復原結束', ops: [patch('poll', poll.id, { status: 'Open' })] } };
  },
  /**
   * 採用一個選項：建立行程（參加者＝選這個選項參加的成員）並把調查標成已採用；同一個 Mutation、同一個 operationId，
   * 復原時一起撤銷。參加者會收到通知（pollNotices）。
   */
  adoptPoll(s: SyncState, poll: PollLike, optionId: string, pick: { date?: string | null; time?: string | null }, nowMs: number, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (poll.status === 'Adopted') return '這個調查已經採用了';
    const ev = adoptedEvent(poll, optionId, liveRows<PollVoteLike>(s, 'pollVote').filter((v) => v.pollId === poll.id), liveRows<{ id: string }>(s, 'member').map((m) => m.id), pick);
    if (typeof ev === 'string') return ev;
    const eventId = uuid();
    const operationId = uuid();
    return {
      label: `採用「${poll.title}」`,
      ops: [create('planEvent', eventId, { ...ev, operationId }), patch('poll', poll.id, { status: 'Adopted', adoptedOption: optionId, planEventId: eventId, adoptedAt: nowMs, adoptedDate: ev.startDate, operationId })],
      ids: { eventId, operationId },
      undo: { label: '復原採用', ops: [del('planEvent', eventId), patch('poll', poll.id, { status: poll.status, adoptedOption: null, planEventId: null, adoptedAt: null, adoptedDate: null })] },
    };
  },
  /** 提醒未回覆（每天最多一次）：未回覆的人會收到新的一則通知與推播；只有發起人或管理者 */
  nudgePoll(s: SyncState, poll: PollLike, today: string, nowMs: number, me: string | null): (Mutation & { undo: Mutation }) | string {
    const deny = pollManagerError(s, poll.id, me);
    if (deny) return deny;
    if (pollState(poll, nowMs) !== 'Open') return '調查已截止';
    if (!canNudge(poll, today)) return '今天已經提醒過了，明天再提醒';
    return { label: '提醒未回覆', ops: [patch('poll', poll.id, { nudgedOn: today, nudgedAt: nowMs })], undo: { label: '復原提醒', ops: [patch('poll', poll.id, { nudgedOn: poll.nudgedOn ?? null, nudgedAt: poll.nudgedAt ?? null })] } };
  },
  /** 刪除（軟刪除）；只有發起人或管理者 */
  deletePoll(s: SyncState, id: string, me: string | null): Mutation | string {
    const deny = pollManagerError(s, id, me);
    if (deny) return deny;
    return { label: '刪除調查', ops: [del('poll', id)] };
  },
  restorePoll(id: string): Mutation {
    return { label: '復原調查', ops: [restore('poll', id)] };
  },
  // ── 紀念日（#80 ③）──
  saveAnniversary(existing: { id: string } | null, fields: Omit<AnniversaryLike, 'id'>, thisYear: number): Mutation | string {
    const f = { ...fields, name: fields.name.trim(), leap: fields.lunar ? !!fields.leap : false, year: fields.year ?? null, memberId: fields.memberId ?? null, giftBudget: fields.giftBudget ?? null, note: fields.note?.trim() || null, remindDays: [...new Set(fields.remindDays)].sort((a, b) => b - a) };
    const err = validateAnniversary(f, thisYear);
    if (err) return err;
    if (existing) return { label: `更新「${f.name}」`, ops: [patch('anniversary', existing.id, f)] };
    const id = uuid();
    return { label: `新增「${f.name}」`, ops: [create('anniversary', id, f)], ids: { id } };
  },
  deleteAnniversary(id: string): Mutation {
    return { label: '刪除紀念日', ops: [del('anniversary', id)] };
  },
  restoreAnniversary(id: string): Mutation {
    return { label: '復原紀念日', ops: [restore('anniversary', id)] };
  },
  /** 紀念日加採購（使用者在確認面板勾選後才呼叫）：已在採購清單的略過；來源記成這個紀念日；可復原 */
  anniversaryShopping(s: SyncState, a: Pick<AnniversaryLike, 'id' | 'name'>, names: string[]): (Mutation & { undo: Mutation }) | string {
    const pending = liveRows<ShoppingRow>(s, 'shopping').filter((r) => r.status === 'Pending');
    const items = liveRows<ItemRow>(s, 'item');
    const ops: OpDraft[] = [];
    for (const raw of names) {
      const name = raw.trim();
      if (!name) continue;
      const item = items.find((i) => i.name === name);
      if (pending.some((r) => (item ? r.itemId === item.id : r.name === name))) continue;
      ops.push(create('shopping', uuid(), { itemId: item?.id ?? null, name, quantity: 1, unit: item?.baseUnit ?? '個', source: 'Manual', status: 'Pending', checked: false, sourceRef: { module: 'plans', kind: 'anniversary', id: a.id, label: a.name } }));
    }
    if (!ops.length) return names.length ? '都已在採購清單上' : '請選擇要買的東西';
    return { label: `加入採購清單 ${ops.length} 項`, ops, undo: { label: '復原加入採購清單', ops: ops.map((o) => del('shopping', o.entityId)) } };
  },
  /** 紀念日記帳（使用者在確認面板確認金額後才呼叫）：共用帳支出，帶入禮物預算 */
  anniversaryEntry(a: Pick<AnniversaryLike, 'id' | 'name'>, input: { amount: number; date: string; note: string; paymentMethod: string }): Mutation | string {
    const m = mutations.addEntry({ type: 'Expense', amount: input.amount, date: input.date, category: 'other', paymentMethod: input.paymentMethod, note: input.note.trim() || `${a.name}禮物`, source: 'Manual', sourceRefId: a.id }, null);
    if (typeof m === 'string') return m;
    return { ...m, label: `記帳「${input.note.trim() || `${a.name}禮物`}」` };
  },
  saveGoal(existing: { id: string } | null, fields: { name: string; targetAmount: number; targetDate: string; color: string; startDate: string }): Mutation | string {
    if (!fields.name.trim()) return '請輸入目標名稱';
    if (!(fields.targetAmount > 0)) return '目標金額需大於 0';
    if (fields.targetDate <= fields.startDate) return '目標日需晚於今天';
    if (existing) return { label: '更新目標', ops: [patch('savingsGoal', existing.id, { ...fields, name: fields.name.trim() })] };
    const id = uuid();
    return { label: `新增目標「${fields.name.trim()}」`, ops: [create('savingsGoal', id, { ...fields, name: fields.name.trim() })], ids: { id } };
  },
  deleteGoal(id: string): Mutation {
    return { label: '刪除目標', ops: [del('savingsGoal', id)] };
  },
  restoreGoal(id: string): Mutation {
    return { label: '復原目標', ops: [restore('savingsGoal', id)] };
  },
  /** 存入：寫入家計簿「儲蓄」轉帳（不計支出） */
  deposit(goal: { id: string; name: string }, amount: number, date: string, memberId: string | null): Mutation | string {
    if (!(amount > 0)) return '金額需大於 0';
    const id = uuid();
    const entryId = uuid();
    return {
      label: `存入「${goal.name}」`,
      ops: [
        create('savingsDeposit', id, { goalId: goal.id, amount, date, userId: memberId, ledgerEntryId: entryId }),
        entryOp(entryId, { type: 'Transfer', amount, date, category: 'savings', paymentMethod: 'Bank', note: `存入「${goal.name}」`, source: 'Manual', sourceRefId: id }, null, undefined, null),
      ],
      ids: { id, entryId },
    };
  },
  undoDeposit(depositId: string, entryId: string): Mutation {
    return { label: '取消存入', ops: [del('savingsDeposit', depositId), del('ledgerEntry', entryId)] };
  },
  restoreDeposit(depositId: string, entryId: string): Mutation {
    return { label: '復原存入', ops: [restore('savingsDeposit', depositId), restore('ledgerEntry', entryId)] };
  },

  // ── 車輛 ──
  saveVehicle(
    existing: VehicleRow | null,
    fields: {
      name: string; model: string; year: number | null; plate: string; kind: VehicleKind; odometer: number; shared?: boolean;
      /** #81 排氣量（cc）與用途：估算牌照稅、燃料費 */
      displacement?: number | null; use?: VehicleUse | null;
      warrantyUntil?: string | null; warrantyKm?: number | null; extWarrantyUntil?: string | null; extWarrantyKm?: number | null; inspectionDue?: string | null;
      /** issue 165 出廠月份（選填） */
      madeMonth?: number | null;
      /** 驗車週期（月）；null＝智慧判讀、0＝不重複 */
      inspectionEveryMonths?: number | null;
      /** 固定驗車月份：有給時由它算下次驗車日（月份與週期沒變就保留原本的下次驗車日） */
      inspectionMonth?: number | null;
      /** 舊欄位（#38 前）；新車不再使用，改用保養項目與保單 */
      serviceEveryKm?: number | null; serviceEveryMonths?: number | null; lastServiceKm?: number | null; lastServiceDate?: string | null; insuranceExpiry?: string | null;
    },
    today: string,
    /** 新車：依車種建議清單勾選的保養項目 */
    presets: Array<{ name: string; everyKm: number | null; everyMonths: number | null }> = [],
  ): Mutation | string {
    if (!fields.name.trim()) return '請輸入車輛名稱';
    if (!(fields.odometer >= 0)) return '請輸入里程';
    for (const k of ['warrantyKm', 'extWarrantyKm'] as const) if (fields[k] != null && !(fields[k]! > 0)) return '保固里程需大於 0';
    if (fields.displacement != null && !(fields.displacement > 0 && fields.displacement < 20000)) return '排氣量需在 1–19,999 cc';
    const everyErr = validateInspectionEvery(fields.inspectionEveryMonths);
    if (everyErr) return everyErr;
    const monthErr = validateInspectionMonth(fields.inspectionMonth) ?? validateMadeMonth(fields.madeMonth);
    if (monthErr) return monthErr;
    if ('inspectionMonth' in fields) {
      const month = fields.inspectionMonth ?? null;
      const same = existing && existing.inspectionDue && (existing.inspectionMonth ?? Number(existing.inspectionDue.slice(5, 7))) === month && (existing.inspectionEveryMonths ?? null) === (fields.inspectionEveryMonths ?? null);
      fields = { ...fields, inspectionMonth: month, inspectionDue: same ? existing.inspectionDue : inspectionDueFromMonth(month, today, fields.inspectionEveryMonths, fields) };
    }
    if (fields.inspectionEveryMonths && !fields.inspectionDue) return '設定驗車週期請先選驗車月份';
    const f = { ...fields, ...(fields.inspectionDue ? { inspectionDue: inspectionMonthEnd(fields.inspectionDue) } : {}), name: fields.name.trim(), plate: fields.plate.trim().toUpperCase(), shared: !!fields.shared };
    if (existing) {
      const { odometer, ...rest } = f;
      // 里程只能透過更新里程或紀錄往上調整
      const ops = [patch('vehicle', existing.id, odometer > existing.odometer ? { ...rest, odometer, odometerAt: today } : rest)];
      return { label: '更新車輛', ops };
    }
    const id = uuid();
    const ops: OpDraft[] = [create('vehicle', id, { ...f, odometerAt: today, schema: VEHICLE_SCHEMA, serviceEveryKm: null, serviceEveryMonths: null, lastServiceKm: null, lastServiceDate: null, insuranceExpiry: null })];
    for (const p of presets) ops.push(create('serviceItem', uuid(), { vehicleId: id, name: p.name, everyKm: p.everyKm, everyMonths: p.everyMonths, lastKm: f.odometer, lastDate: today }));
    return { label: `新增「${f.name}」`, ops, ids: { id } };
  },
  /** 完成驗車：下次驗車月按週期（或依車齡智慧判讀）往後推，不重複就清掉；復原用 undoInspection */
  completeInspection(v: VehicleRow, today: string): Mutation | string {
    if (!v.inspectionDue) return '這台車沒有設定驗車日';
    const next = nextInspectionDue(v.inspectionDue, v.inspectionEveryMonths, today, v);
    return { label: '完成驗車', ops: [patch('vehicle', v.id, { inspectionDue: next })] };
  },
  undoInspection(vehicleId: string, prevDue: string | null): Mutation {
    return { label: '復原驗車', ops: [patch('vehicle', vehicleId, { inspectionDue: prevDue })] };
  },
  /** issue 165-B 停用車輛（已出售／不再使用）：不提醒、不出現在調配；資料保留，可恢復使用 */
  retireVehicle(v: VehicleRow, kind: VehicleRetired, today: string): Mutation & { undo: Mutation } {
    return {
      label: `${v.name}${RETIRED_LABEL[kind]}`, ops: [patch('vehicle', v.id, { retired: kind, retiredAt: today })],
      undo: { label: `復原${v.name}`, ops: [patch('vehicle', v.id, { retired: v.retired ?? null, retiredAt: v.retiredAt ?? null })] },
    };
  },
  reactivateVehicle(v: VehicleRow): Mutation & { undo: Mutation } {
    return {
      label: `${v.name}恢復使用`, ops: [patch('vehicle', v.id, { retired: null, retiredAt: null })],
      undo: { label: `復原${v.name}`, ops: [patch('vehicle', v.id, { retired: v.retired ?? null, retiredAt: v.retiredAt ?? null })] },
    };
  },
  deleteVehicle(id: string): Mutation {
    return { label: '刪除車輛', ops: [del('vehicle', id)] };
  },
  restoreVehicle(id: string): Mutation {
    return { label: '復原車輛', ops: [restore('vehicle', id)] };
  },
  /**
   * 舊資料移轉（#38）：強制險到期 → 強制險保單；保養週期 → 「定期保養」項目。
   * id 固定（兩台裝置同時移轉也只會有一筆）；舊欄位保留不刪，車輛標記 schema 2。
   */
  migrateVehicles(s: SyncState): Mutation | null {
    const ops: OpDraft[] = [];
    for (const v of vehiclesToMigrate(s)) {
      const { policy, item } = legacyVehicleDrafts(v);
      if (policy && !getRow(s, 'vehiclePolicy', policy.id)) {
        const { id, ...rest } = policy;
        ops.push(create('vehiclePolicy', id, { ...rest, recordId: null, migratedFrom: 'insuranceExpiry' }));
      }
      if (item && !getRow(s, 'serviceItem', item.id)) {
        const { id, ...rest } = item;
        ops.push(create('serviceItem', id, { ...rest, migratedFrom: 'serviceEvery' }));
      }
      ops.push(patch('vehicle', v.id, { schema: VEHICLE_SCHEMA }));
    }
    return ops.length ? { label: '車輛資料移轉', ops } : null;
  },
  /** 更新里程：不可倒退；超過 5,000 km 需由畫面先確認（confirmed） */
  updateOdometer(v: VehicleRow, km: number, date: string, confirmed = false): Mutation | string {
    const r = validateOdometer(v.odometer, km);
    if (r.error) return r.error;
    if (r.confirm && !confirmed) return `confirm:${r.confirm}`;
    return { label: '更新里程', ops: [patch('vehicle', v.id, { odometer: km, odometerAt: date })] };
  },
  /**
   * 新增紀錄：同步寫入家計簿「交通」支出；里程大於目前值時更新車輛里程；
   * 定期保養重設下次保養基準。全部同一個 operationId。
   */
  addRecord(v: VehicleRow, fields: { type: RecordType; date: string; odometer: number | null; amount: number; liters: number | null; fullTank: boolean; note: string; isRegularService: boolean; paymentMethod?: string; policyId?: string | null; photo?: string | null }, memberId: string | null): Mutation | string {
    const f = { ...fields, odometer: NEEDS_ODOMETER.includes(fields.type) || fields.odometer ? fields.odometer : null, liters: fields.type === 'Fuel' || fields.type === 'Charge' ? fields.liters : null, isRegularService: fields.type === 'Service' && fields.isRegularService };
    const err = validateRecord(f);
    if (err) return err;
    const id = uuid();
    const entryId = uuid();
    const note = `${v.name} ${RECORD_LABEL[f.type]}${f.note.trim() ? `・${f.note.trim()}` : ''}`;
    const { paymentMethod, photo, ...rec } = f;
    const ops: OpDraft[] = [
      // photo：收據照片雜湊（#79，照片本身只存在裝置的照片快取，與保單照片相同）
      create('vehicleRecord', id, { ...rec, policyId: f.policyId ?? null, note: f.note.trim(), vehicleId: v.id, ledgerEntryId: entryId, operationId: id, userId: memberId, ...(photo ? { photo } : {}) }),
      entryOp(entryId, { type: 'Expense', amount: f.amount, date: f.date, category: 'transport', paymentMethod: paymentMethod ?? 'Cash', note, source: 'Vehicle', sourceRefId: id }, null, undefined, id),
    ];
    const vp: Record<string, unknown> = {};
    if (f.odometer != null && f.odometer > v.odometer) Object.assign(vp, { odometer: f.odometer, odometerAt: f.date });
    if (f.isRegularService && f.odometer != null) Object.assign(vp, { lastServiceKm: f.odometer, lastServiceDate: f.date });
    if (Object.keys(vp).length) ops.push(patch('vehicle', v.id, vp));
    return { label: `記錄${RECORD_LABEL[f.type]}`, ops, ids: { id, entryId } };
  },
  /** 修改紀錄（金額、日期、備註同步更新家計簿）；補登保養時沒填金額的，補上金額才記帳 */
  updateRecord(v: VehicleRow, r: VehicleRecordRow, fields: { date: string; odometer: number | null; amount: number; liters: number | null; fullTank: boolean; note: string; isRegularService: boolean; photo?: string | null }): Mutation | string {
    const err = validateRecord({ type: r.type, ...fields });
    if (err) return err;
    const note = `${v.name} ${RECORD_LABEL[r.type]}${fields.note.trim() ? `・${fields.note.trim()}` : ''}`;
    const { photo, ...rest } = fields;
    const ops: OpDraft[] = [patch('vehicleRecord', r.id, { ...rest, note: fields.note.trim(), isRegularService: r.type === 'Service' && fields.isRegularService, ...(photo !== undefined && photo !== (r.photo ?? null) ? { photo } : {}) })];
    if (r.ledgerEntryId) ops.push(patch('ledgerEntry', r.ledgerEntryId, { amount: fields.amount, date: fields.date, note }));
    else {
      const entryId = uuid();
      ops.push(entryOp(entryId, { type: 'Expense', amount: fields.amount, date: fields.date, category: 'transport', paymentMethod: 'Cash', note, source: 'Vehicle', sourceRefId: r.id }, null, undefined, r.operationId), patch('vehicleRecord', r.id, { ledgerEntryId: entryId }));
    }
    const vp: Record<string, unknown> = {};
    if (fields.odometer != null && fields.odometer > v.odometer) Object.assign(vp, { odometer: fields.odometer, odometerAt: fields.date });
    if (r.type === 'Service' && fields.isRegularService && fields.odometer != null && fields.odometer >= (v.lastServiceKm ?? 0)) Object.assign(vp, { lastServiceKm: fields.odometer, lastServiceDate: fields.date });
    if (Object.keys(vp).length) ops.push(patch('vehicle', v.id, vp));
    return { label: '更新紀錄', ops };
  },
  /** 刪除紀錄：家計簿那筆一併刪除 */
  deleteRecord(r: VehicleRecordRow): Mutation {
    return { label: `刪除${RECORD_LABEL[r.type]}紀錄`, ops: [del('vehicleRecord', r.id), ...(r.ledgerEntryId ? [del('ledgerEntry', r.ledgerEntryId)] : [])] };
  },
  restoreRecord(r: VehicleRecordRow): Mutation {
    return { label: '復原紀錄', ops: [restore('vehicleRecord', r.id), ...(r.ledgerEntryId ? [restore('ledgerEntry', r.ledgerEntryId)] : [])] };
  },

  // ── 車輛：保險保單（#38）──
  /**
   * 新增／編輯保單。保費記帳到家計簿「交通・保險」：同時建立一筆車輛「保險」紀錄（統計一起算），
   * 修改保費時同步更新；保費留空不記帳。
   */
  savePolicy(s: SyncState, existing: PolicyRow | null, v: VehicleRow, fields: Omit<PolicyLike, 'id' | 'vehicleId' | 'renewedBy'> & { photo?: string | null }, memberId: string | null): (Mutation & { policyId: string }) | string {
    const err = validatePolicy(fields);
    if (err) return err;
    const f = { ...fields, payPlan: (fields.payPlan ?? 'Once') as PayPlan, insurer: fields.insurer.trim(), policyNo: fields.policyNo.trim(), coverage: fields.coverage.trim(), agentName: fields.agentName.trim(), agentPhone: fields.agentPhone.trim(), remindDays: [...new Set(fields.remindDays)].sort((a, b) => b - a) };
    const id = existing?.id ?? uuid();
    const ops: OpDraft[] = [];
    const label = `${POLICY_KIND_LABEL[f.kind]}保費${f.insurer ? `・${f.insurer}` : ''}`;
    const rec = existing?.recordId ? getRow<VehicleRecordRow>(s, 'vehicleRecord', existing.recordId) : undefined;
    let recordId = existing?.recordId ?? null;
    // issue 165 分期繳：產生連結這張保單的固定支出（每期記帳與提醒），生效日不先記總額
    const inst = installmentsFor(f);
    const oldBill = existing?.billId ? (s.entities.recurringBill?.[existing.billId] as { id: string; isDeleted: boolean } | undefined) : undefined;
    let billId: string | null = existing?.billId ?? null;
    if (inst) {
      const freq: BillFrequency = ({ Yearly: 'Yearly', HalfYear: 'HalfYear', Quarterly: 'Quarterly', Monthly: 'Monthly' } as const)[f.payPlan as Exclude<PayPlan, 'Once'>];
      const bill = pickBillFields({
        name: `${v.name} ${label}`, kind: 'Insurance', category: 'transport', frequency: freq, months: monthsFrom(freq, Number(f.startDate.slice(5, 7))), dueDay: Number(f.startDate.slice(8, 10)),
        windowStart: null, dueOffset: 0, amount: inst.per, firstAmount: inst.first, estimate: false, remindDays: [7, 1], paymentMethod: null, vehicleId: v.id, policyId: id, taxKey: null,
        // 迄日用最後一期日期：保單迄日差 1 天也算整月期，不能因此多出一期
        startDate: f.startDate, endDate: inst.dates[inst.dates.length - 1], active: true,
      });
      if (oldBill) ops.push(...(oldBill.isDeleted ? [restore('recurringBill', oldBill.id)] : []), patch('recurringBill', oldBill.id, bill));
      else { billId = uuid(); ops.push(create('recurringBill', billId, { ownerUserId: null, sealed: null, ...bill })); }
      if (rec && !rec.isDeleted) { ops.push(...mutations.deleteRecord(rec).ops); recordId = null; }
    } else if (oldBill && !oldBill.isDeleted) {
      ops.push(del('recurringBill', oldBill.id));
    }
    if (inst) {
      // 分期：保費改由固定支出每期記帳
    } else if (f.premium && f.premium > 0) {
      if (rec && !rec.isDeleted) {
        const m = mutations.updateRecord(v, rec, { date: f.startDate, odometer: rec.odometer, amount: f.premium, liters: null, fullTank: false, note: label, isRegularService: false });
        if (typeof m === 'string') return m;
        ops.push(...m.ops);
      } else {
        const m = mutations.addRecord(v, { type: 'Insurance', date: f.startDate, odometer: null, amount: f.premium, liters: null, fullTank: false, note: label, isRegularService: false, policyId: id }, memberId);
        if (typeof m === 'string') return m;
        ops.push(...m.ops);
        recordId = m.ids!.id;
      }
    } else if (rec && !rec.isDeleted) {
      ops.push(...mutations.deleteRecord(rec).ops);
      recordId = null;
    }
    ops.unshift(existing ? patch('vehiclePolicy', id, { ...f, recordId, billId }) : create('vehiclePolicy', id, { ...f, vehicleId: v.id, recordId, billId, renewedBy: null }));
    return { label: existing ? '更新保單' : `新增${POLICY_KIND_LABEL[f.kind]}`, ops, policyId: id };
  },
  /** 續保：沿用目前保單建立下一期（起訖日順延，其餘帶入可改）；舊保單標記已續保 */
  renewPolicy(s: SyncState, p: PolicyRow, v: VehicleRow, fields: Omit<PolicyLike, 'id' | 'vehicleId' | 'renewedBy'>, memberId: string | null): (Mutation & { policyId: string }) | string {
    const m = mutations.savePolicy(s, null, v, fields, memberId);
    if (typeof m === 'string') return m;
    return { ...m, label: `續保${POLICY_KIND_LABEL[p.kind]}`, ops: [...m.ops, patch('vehiclePolicy', p.id, { renewedBy: m.policyId })] };
  },
  /**
   * 一鍵續保（「接下來」左滑「已續保」、完成續保待辦）：沿用目前保單順延一期，保單號碼清空；
   * 保費沿用上一期（premium 有給就用新的），記入家計簿。復原用 undoRenewPolicy。
   */
  quickRenewPolicy(s: SyncState, p: PolicyRow, v: VehicleRow, memberId: string | null, premium?: number | null): (Mutation & { policyId: string; endDate: string }) | string {
    if (p.renewedBy) return '這張保單已續保';
    const d = renewalDraft(p);
    // 分期時 premium 當成總額（issue 165 擁有者決定），savePolicy 會拆成每期
    const fields = { kind: d.kind, insurer: d.insurer, policyNo: '', coverage: d.coverage, startDate: d.startDate, endDate: d.endDate, premium: premium ?? d.premium, agentName: d.agentName, agentPhone: d.agentPhone, remindDays: [...d.remindDays], payPlan: d.payPlan ?? 'Once' };
    const m = mutations.renewPolicy(s, p, v, fields, memberId);
    return typeof m === 'string' ? m : { ...m, endDate: d.endDate };
  },
  undoRenewPolicy(m: Mutation & { policyId: string }, oldId: string): Mutation {
    return { label: '復原續保', ops: [...m.ops.filter((o) => o.kind === 'create').map((o) => del(o.entity, o.entityId)), patch('vehiclePolicy', oldId, { renewedBy: null })] };
  },
  /** 刪除保單：保費紀錄與家計簿一併刪除；續保來的保單刪除時，舊保單恢復為目前有效 */
  deletePolicy(s: SyncState, p: PolicyRow): Mutation {
    const ops: OpDraft[] = [del('vehiclePolicy', p.id)];
    const rec = p.recordId ? getRow<VehicleRecordRow>(s, 'vehicleRecord', p.recordId) : undefined;
    if (rec && !rec.isDeleted) ops.push(...mutations.deleteRecord(rec).ops);
    // issue 165 分期的固定支出一起停用（軟刪除；已繳的期別與帳目保留）
    const bill = p.billId ? getRow<{ isDeleted: boolean }>(s, 'recurringBill', p.billId) : undefined;
    if (bill && !bill.isDeleted) ops.push(del('recurringBill', p.billId!));
    for (const old of liveRows<PolicyRow>(s, 'vehiclePolicy')) if (old.renewedBy === p.id) ops.push(patch('vehiclePolicy', old.id, { renewedBy: null }));
    return { label: '刪除保單', ops };
  },
  restorePolicy(s: SyncState, p: PolicyRow, previous: string[]): Mutation {
    const ops: OpDraft[] = [restore('vehiclePolicy', p.id)];
    const rec = p.recordId ? getRow<VehicleRecordRow>(s, 'vehicleRecord', p.recordId) : undefined;
    if (rec) ops.push(...mutations.restoreRecord(rec).ops);
    if (p.billId && s.entities.recurringBill?.[p.billId]) ops.push(restore('recurringBill', p.billId));
    for (const id of previous) ops.push(patch('vehiclePolicy', id, { renewedBy: p.id }));
    return { label: '復原保單', ops };
  },
  saveClaim(existing: ClaimRow | null, policyId: string, fields: { date: string; reason: string; amount: number | null; status: ClaimStatus }): Mutation | string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) return '請輸入日期';
    if (!fields.reason.trim()) return '請輸入事由';
    if (fields.amount != null && !(fields.amount >= 0)) return '金額格式不正確';
    const f = { ...fields, reason: fields.reason.trim() };
    if (existing) return { label: '更新理賠紀錄', ops: [patch('vehicleClaim', existing.id, f)] };
    const id = uuid();
    return { label: '新增理賠紀錄', ops: [create('vehicleClaim', id, { ...f, policyId })], ids: { id } };
  },
  deleteClaim(id: string): Mutation {
    return { label: '刪除理賠紀錄', ops: [del('vehicleClaim', id)] };
  },
  restoreClaim(id: string): Mutation {
    return { label: '復原理賠紀錄', ops: [restore('vehicleClaim', id)] };
  },

  // ── 車輛：保養項目（#38）──
  saveServiceItem(existing: ServiceItemRow | null, v: VehicleRow, fields: { name: string; everyKm: number | null; everyMonths: number | null; lastKm: number | null; lastDate: string | null }): Mutation | string {
    if (!fields.name.trim()) return '請輸入項目名稱';
    if (!fields.everyKm && !fields.everyMonths) return '請填每幾 km 或每幾個月';
    if ((fields.everyKm != null && !(fields.everyKm > 0)) || (fields.everyMonths != null && !(fields.everyMonths > 0))) return '週期需大於 0';
    const f = { ...fields, name: fields.name.trim() };
    if (existing) return { label: '更新保養項目', ops: [patch('serviceItem', existing.id, f)] };
    const id = uuid();
    return { label: `新增保養項目「${f.name}」`, ops: [create('serviceItem', id, { ...f, vehicleId: v.id, lastKm: f.lastKm ?? v.odometer, lastDate: f.lastDate ?? null })], ids: { id } };
  },
  deleteServiceItem(id: string): Mutation {
    return { label: '刪除保養項目', ops: [del('serviceItem', id)] };
  },
  restoreServiceItem(id: string): Mutation {
    return { label: '復原保養項目', ops: [restore('serviceItem', id)] };
  },
  /**
   * 補登保養：只要日期與項目；勾選的項目各自重新起算。
   * 里程、金額選填：沒填里程用目前里程起算；沒填金額只留紀錄不記帳（之後補上金額才記入家計簿）。
   */
  logService(s: SyncState, v: VehicleRow, input: { date: string; itemIds: string[]; odometer: number | null; amount: number | null; note: string; photo?: string | null }, memberId: string | null, today: string): (Mutation & { recordId: string }) | string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return '請選擇日期';
    if (input.date > today) return '日期不能晚於今天';
    const items = input.itemIds.map((id) => getRow<ServiceItemRow>(s, 'serviceItem', id)).filter((x): x is ServiceItemRow => !!x && !x.isDeleted && x.vehicleId === v.id);
    if (!items.length) return '請勾選做了哪些項目';
    if (input.amount != null && !(input.amount > 0)) return '金額需大於 0';
    if (input.odometer != null && !(input.odometer > 0)) return '里程格式不正確';
    const km = input.odometer ?? v.odometer;
    const names = items.map((i) => i.name).join('、');
    const note = input.note.trim() || names;
    let ops: OpDraft[];
    let recordId: string;
    if (input.amount) {
      const m = mutations.addRecord(v, { type: 'Service', date: input.date, odometer: km, amount: input.amount, liters: null, fullTank: false, note, isRegularService: false, photo: input.photo ?? null }, memberId);
      if (typeof m === 'string') return m;
      recordId = m.ids!.id;
      ops = m.ops;
      ops[0] = { ...ops[0], fields: { ...ops[0].fields, serviceItemIds: items.map((i) => i.id) } };
    } else {
      recordId = uuid();
      ops = [create('vehicleRecord', recordId, { type: 'Service', date: input.date, odometer: km, amount: 0, liters: null, fullTank: false, note, isRegularService: false, vehicleId: v.id, ledgerEntryId: null, operationId: recordId, userId: memberId, serviceItemIds: items.map((i) => i.id), ...(input.photo ? { photo: input.photo } : {}) })];
      if (input.odometer != null && input.odometer > v.odometer) ops.push(patch('vehicle', v.id, { odometer: input.odometer, odometerAt: input.date }));
    }
    for (const it of items) ops.push(patch('serviceItem', it.id, { lastKm: km, lastDate: input.date, lastRecordId: recordId }));
    return { label: `補登保養：${names}`, ops, recordId };
  },
  /** 復原補登保養：刪除這次建立的紀錄（與家計簿），項目回到原本的上次里程與日期 */
  undoLogService(done: Mutation, before: Array<Pick<ServiceItemRow, 'id' | 'lastKm' | 'lastDate'>>, odometerBefore: { vehicleId: string; odometer: number; odometerAt: string } | null): Mutation {
    const ops: OpDraft[] = done.ops.filter((o) => o.kind === 'create').map((o) => del(o.entity, o.entityId));
    for (const b of before) ops.push(patch('serviceItem', b.id, { lastKm: b.lastKm, lastDate: b.lastDate }));
    if (odometerBefore) ops.push(patch('vehicle', odometerBefore.vehicleId, { odometer: odometerBefore.odometer, odometerAt: odometerBefore.odometerAt }));
    return { label: '復原補登保養', ops };
  },

  // ── 車輛：共用車調配（#38）──
  /**
   * 預約用車（只要時間）：預約人自動是自己；共用資料只有「誰、哪個時段」。
   * 備註選填，用個人金鑰加密另存（bookingNote），家人看不到。
   */
  saveBooking(s: SyncState, existing: BookingRow | null, input: { vehicleId: string; kind: BookingKind; start: string; end: string; note?: string }, memberId: string, names: { member: (id: string) => string; vehicle: (id: string) => string }, sealNote?: (note: string) => string): Mutation | string {
    const v = getRow<VehicleRow>(s, 'vehicle', input.vehicleId);
    if (!v || v.isDeleted) return '找不到這台車';
    if (input.kind === 'Use' && !v.shared) return '只有共用車可以預約';
    const draft = { id: existing?.id, vehicleId: input.vehicleId, memberId: existing?.memberId ?? memberId, kind: input.kind, start: input.start, end: input.end };
    const r = checkBooking(allBookings(s), draft, names.member, names.vehicle);
    if (r) return r.suggestion ? `${r.error}；下一個可用：${formatSlot(r.suggestion)}` : r.error;
    const id = existing?.id ?? uuid();
    const ops: OpDraft[] = [existing ? patch('vehicleBooking', id, { start: input.start, end: input.end }) : create('vehicleBooking', id, { vehicleId: input.vehicleId, memberId, kind: input.kind, start: input.start, end: input.end, cancelled: false, returnedAt: null })];
    const note = input.note?.trim() ?? '';
    const noteRow = getRow<BookingNoteRow>(s, 'bookingNote', id);
    if (note) {
      if (!sealNote) return '無法加密備註';
      ops.push(noteRow ? patch('bookingNote', id, { sealed: sealNote(note) }) : create('bookingNote', id, { ownerUserId: memberId, sealed: sealNote(note) }));
      if (noteRow?.isDeleted) ops.push(restore('bookingNote', id));
    } else if (noteRow && !noteRow.isDeleted) ops.push(del('bookingNote', id));
    return { label: input.kind === 'Block' ? '設定保養停用' : existing ? '更新預約' : '預約用車', ops, ids: { id } };
  },
  /** 取消預約（狀態變「取消」，可復原） */
  cancelBooking(id: string, cancelled = true): Mutation {
    return { label: cancelled ? '取消預約' : '復原預約', ops: [patch('vehicleBooking', id, { cancelled })] };
  },
  /** 已還車（選填）：有填還車里程才更新車輛里程，沿用里程驗證規則 */
  returnVehicle(s: SyncState, b: BookingRow, km: number | null, now: string, confirmed = false): Mutation | string {
    const ops: OpDraft[] = [patch('vehicleBooking', b.id, { returnedAt: now < b.end ? now : b.end })];
    if (km != null) {
      const v = getRow<VehicleRow>(s, 'vehicle', b.vehicleId);
      if (!v) return '找不到這台車';
      const m = mutations.updateOdometer(v, km, now.slice(0, 10), confirmed);
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
    }
    return { label: '已還車', ops };
  },
  /**
   * 車輛到期項目轉成待辦（驗車、保養、續保…）；完成待辦時可順便記支出（completeVehicleTodo）。
   */
  vehicleTodo(s: SyncState, v: VehicleRow, u: { key: string; label: string; date: string | null }, today: string): Mutation | string {
    const date = !u.date || u.date < today ? today : u.date;
    return mutations.linkTodo(s, { title: `${v.name}${u.label}`, date, source: { module: 'vehicle', kind: 'vehicle', id: `${v.id}:${u.key}`, label: `${v.name}・${u.label}` }, assignee: null, remind: 'Day1' });
  },
  /** 完成車輛待辦並記支出（金額選填）：記成對應類型的車輛紀錄，一併記入家計簿 */
  completeVehicleTodo(s: SyncState, e: PlanEventLike, occurrence: string, input: { amount: number | null; type: RecordType; date: string }, memberId: string | null): Mutation | string {
    const ops: OpDraft[] = [...mutations.completeTodo(e.id, occurrence, memberId).ops];
    const [vid, key] = e.source?.id?.split(':') ?? [];
    const v = vid ? getRow<VehicleRow>(s, 'vehicle', vid) : undefined;
    // 驗車待辦完成＝完成驗車：下次驗車日依週期往後推
    if (key === 'inspection' && v && !v.isDeleted && v.inspectionDue) {
      const m = mutations.completeInspection(v, input.date);
      if (typeof m !== 'string') ops.push(...m.ops);
    }
    // 續保待辦完成＝一鍵續保：金額當作新一期保費（不另記一筆）
    const pol = key === 'policy' && v && !v.isDeleted ? getRow<PolicyRow>(s, 'vehiclePolicy', e.source!.id!.split(':')[2]) : undefined;
    if (pol && !pol.isDeleted && !pol.renewedBy) {
      const m = mutations.quickRenewPolicy(s, pol, v!, memberId, input.amount || null);
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
      return { label: '完成待辦', ops };
    }
    if (input.amount) {
      if (!v || v.isDeleted) return '找不到這台車';
      const m = mutations.addRecord(v, { type: input.type, date: input.date, odometer: NEEDS_ODOMETER.includes(input.type) ? v.odometer : null, amount: input.amount, liters: null, fullTank: false, note: e.title.replace(v.name, ''), isRegularService: false }, memberId);
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
    }
    return { label: '完成待辦', ops };
  },

  // ── 通知 ──
  /** 個人通知狀態（已讀、完成、略過、明天再提醒）；以成員＋通知 key 決定 id，多台裝置合併 */
  notifyState(memberId: string, key: string, fields: Partial<{ state: NotifyState; readAt: string | null; snoozeUntil: string | null; title: string; body: string; category: string; handledAt: string | null }>, label = '更新通知'): Mutation {
    return { label, ops: [create('notificationState', `${memberId}:${key}`, { memberId, key, ...fields })] };
  },
  markAllRead(memberId: string, keys: string[], nowIso: string): Mutation {
    return { label: '全部已讀', ops: keys.map((key) => create('notificationState', `${memberId}:${key}`, { memberId, key, readAt: nowIso })) };
  },
  /** 復原到之前的狀態 */
  revertNotify(memberId: string, key: string, prev: NotifyStateRow | undefined): Mutation {
    return mutations.notifyState(memberId, key, { state: prev?.state ?? 'Open', readAt: prev?.readAt ?? null, snoozeUntil: prev?.snoozeUntil ?? null }, '復原通知');
  },
  /** 家庭規則：只有管理者能改「誰收到」與提前天數 */
  saveNotifyRule(role: Role, category: NotifyCategory, fields: { audience: Audience; leadDays: number | null }): Mutation | string {
    if (role !== 'Admin') return '只有管理者可以修改誰收到通知';
    if (fields.leadDays != null && !(fields.leadDays >= 0 && fields.leadDays <= 90)) return '提前天數需在 0–90 天';
    return { label: '更新通知規則', ops: [create('notificationRule', `rule:${category}`, { category, ...fields })] };
  },
  saveNotifyPref(memberId: string, category: NotifyCategory, delivery: Delivery): Mutation {
    return { label: '更新通知方式', ops: [create('notificationPref', `${memberId}:${category}`, { memberId, category, delivery })] };
  },
  saveNotifySettings(memberId: string, st: NotifySettings): Mutation | string {
    const ok = (v: string | null) => v == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (!ok(st.quietFrom) || !ok(st.quietTo) || !ok(st.digestTime) || !ok(st.eveningTime ?? null)) return '時間格式應為 HH:MM';
    if ((st.quietFrom == null) !== (st.quietTo == null)) return '勿擾時段需同時設定開始與結束';
    return { label: '更新通知設定', ops: [create('notificationSettings', memberId, { memberId, ...st })] };
  },

  // ── 家計簿 ──
  addEntry(fields: EntryFields, ownerUserId: string | null, seal?: (f: EntryFields) => string): Mutation | string {
    if (fields.amount != null && !(fields.amount > 0)) return '金額需大於 0';
    if (ownerUserId && !seal) return '無法加密個人帳';
    const id = uuid();
    return { label: '記一筆', ops: [entryOp(id, fields, ownerUserId, seal, null)], ids: { id } };
  },
  /** 修改帳目（個人帳整筆重新加密）；可在共用與個人之間切換 */
  updateEntry(entry: EntryView, fields: EntryFields, ownerUserId: string | null, seal?: (f: EntryFields) => string): Mutation | string {
    if (fields.amount != null && !(fields.amount > 0)) return '金額需大於 0';
    if (ownerUserId && !seal) return '無法加密個人帳';
    const f = pickEntryFields(fields);
    const body = ownerUserId
      ? { ownerUserId, sealed: seal!(f), type: null, amount: null, date: null, category: null, paymentMethod: null, note: null, source: null, sourceRefId: null }
      : { ownerUserId: null, sealed: null, ...f };
    const ops: OpDraft[] = [patch('ledgerEntry', entry.id, body)];
    // 補上採購金額時，一併更新採購的總額
    if (entry.source === 'Purchase' && entry.sourceRefId && fields.amount !== entry.amount && !ownerUserId) ops.push(patch('purchase', entry.sourceRefId, { total: fields.amount }));
    return { label: '更新帳目', ops };
  },
  /** 刪除帳目不影響倉管的入庫紀錄 */
  deleteEntry(id: string): Mutation {
    return { label: '刪除帳目', ops: [del('ledgerEntry', id)] };
  },
  restoreEntry(id: string): Mutation {
    return { label: '復原帳目', ops: [restore('ledgerEntry', id)] };
  },
  // ── 固定支出（#81） ──
  /** 新增或修改帳單；個人帳整筆用個人金鑰加密（只有本人解得開） */
  saveBill(existing: BillLike | null, fields: BillFields, ownerUserId: string | null, seal?: (v: unknown) => string): (Mutation & { billId: string }) | string {
    const f = pickBillFields({ ...fields, name: fields.name.trim(), remindDays: [...new Set(fields.remindDays)].sort((a, b) => b - a) });
    const err = validateBill(f);
    if (err) return err;
    if (ownerUserId && !seal) return '無法加密個人帳';
    const body = ownerUserId ? { ownerUserId, sealed: seal!(f), ...Object.fromEntries(Object.keys(f).map((k) => [k, null])) } : { ownerUserId: null, sealed: null, ...f };
    if (existing) return { label: `更新「${f.name}」`, ops: [patch('recurringBill', existing.id, body)], billId: existing.id };
    const id = uuid();
    return { label: `新增固定支出「${f.name}」`, ops: [create('recurringBill', id, body)], billId: id, ids: { id } };
  },
  /** 暫停／恢復提醒（不刪資料） */
  pauseBill(b: BillLike, active: boolean, seal?: (v: unknown) => string): Mutation | string {
    const m = mutations.saveBill(b, { ...b, active }, b.ownerUserId ?? null, seal);
    return typeof m === 'string' ? m : { ...m, label: active ? `恢復「${b.name}」` : `暫停「${b.name}」` };
  },
  deleteBill(id: string): Mutation {
    return { label: '刪除固定支出', ops: [del('recurringBill', id)] };
  },
  restoreBill(id: string): Mutation {
    return { label: '復原固定支出', ops: [restore('recurringBill', id)] };
  },
  /**
   * 標記已繳：記一筆支出（帳單分類、付款方式）＋繳費紀錄，同一個 operationId；有連車輛的稅費另建車輛「稅費」紀錄（統計一起算）。
   * 個人帳的帳目與繳費紀錄都用個人金鑰加密。復原＝undoCreates（一起軟刪除）。
   */
  payBill(b: BillLike, period: string, input: { amount: number; date: string; paymentMethod: string; note?: string }, memberId: string | null, seal?: (v: unknown) => string, vehicle?: { id: string; name: string } | null): Mutation | string {
    if (!(input.amount > 0)) return '請輸入金額';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return '日期格式不正確';
    const owner = b.ownerUserId ?? null;
    if (owner && !seal) return '無法加密個人帳';
    const op = uuid();
    const entryId = uuid();
    const label = billPeriodLabel(b, period);
    const note = input.note?.trim() || `${b.name}（${label}）`;
    const ops: OpDraft[] = [entryOp(entryId, { type: 'Expense', amount: input.amount, date: input.date, category: b.category, paymentMethod: input.paymentMethod, note, source: 'Bill', sourceRefId: b.id }, owner, seal as ((f: EntryFields) => string) | undefined, op)];
    const pay: PaymentFields = { billId: b.id, period, paidAt: input.date, amount: input.amount, entryId, skipped: false, paymentMethod: input.paymentMethod };
    const payId = owner ? uuid() : billPaymentId(b.id, period);
    ops.push(create('billPayment', payId, owner ? { ownerUserId: owner, sealed: seal!(pay), operationId: op } : { ownerUserId: null, sealed: null, ...pay, operationId: op }));
    if (vehicle && !owner) {
      const recId = uuid();
      ops.push(create('vehicleRecord', recId, { vehicleId: vehicle.id, type: b.kind === 'Insurance' ? 'Insurance' : 'Tax', date: input.date, odometer: null, amount: input.amount, liters: null, fullTank: false, isRegularService: false, policyId: b.policyId ?? null, note: b.name, ledgerEntryId: entryId, operationId: op, userId: memberId }));
    }
    return { label: `已繳「${b.name}」`, ops, ids: { entryId, paymentId: payId, operationId: op } };
  },
  /** 略過這期（不記帳）：逾期提醒不再出現；復原＝undoCreates */
  skipBillPeriod(b: BillLike, period: string, today: string, seal?: (v: unknown) => string): Mutation | string {
    const owner = b.ownerUserId ?? null;
    if (owner && !seal) return '無法加密個人帳';
    const pay: PaymentFields = { billId: b.id, period, paidAt: today, amount: null, entryId: null, skipped: true, paymentMethod: null };
    const id = owner ? uuid() : billPaymentId(b.id, period);
    return { label: `略過「${b.name}」這期`, ops: [create('billPayment', id, owner ? { ownerUserId: owner, sealed: seal!(pay), operationId: id } : { ownerUserId: null, sealed: null, ...pay, operationId: id })], ids: { paymentId: id } };
  },
  /** 撤銷某次繳費（從繳費紀錄）：同一個 operationId 的帳目、繳費紀錄、車輛紀錄一起軟刪除 */
  undoBillPayment(s: SyncState, operationId: string): Mutation {
    const ops: OpDraft[] = [];
    for (const entity of ['billPayment', 'ledgerEntry', 'vehicleRecord']) for (const r of liveRows<{ id: string; operationId?: string | null }>(s, entity)) if (r.operationId === operationId) ops.push(del(entity, r.id));
    return { label: '撤銷繳費', ops };
  },
  restoreBillPayment(m: Mutation): Mutation {
    return { label: '復原繳費', ops: m.ops.filter((o) => o.kind === 'delete').map((o) => restore(o.entity, o.entityId)) };
  },
  /** 儲存某月預算（分類 → 金額；0 代表不設） */
  setBudgets(month: string, amounts: Record<string, number>): Mutation {
    const ops: OpDraft[] = [];
    for (const [category, amount] of Object.entries(amounts)) {
      const id = `budget:${month}:${category}`;
      ops.push(amount > 0 ? create('budget', id, { month, category, amount }) : del('budget', id));
    }
    return { label: `儲存 ${month} 預算`, ops };
  },
  setCarrier(memberId: string, carrier: string | null): Mutation | string {
    if (carrier !== null && !isValidCarrier(carrier)) return '格式為「/」加 7 碼英數字，例如 /AB12C3D';
    return { label: '設定載具', ops: [patch('member', memberId, { eInvoiceCarrier: carrier })] };
  },
  /** 是否讓家人在賣場模式與條碼頁出示我的載具 */
  setCarrierShare(memberId: string, share: boolean): Mutation {
    return { label: share ? '讓家人出示載具' : '不讓家人出示載具', ops: [patch('member', memberId, { shareCarrier: share })] };
  },

  // ── 成員 ──
  joinMember(memberId: string, displayName: string, devices: Record<string, string>, inviteNonce?: string): Mutation {
    return {
      label: '加入家庭',
      ops: [create('member', memberId, { displayName: displayName.trim(), role: 'Member', devices, ...(inviteNonce ? { inviteNonce } : {}) }), create('onboarding', memberId, { done: ['household', 'spaces', 'invite'], hidden: false })],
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
  /** 同一成員的新裝置登記（附配對碼證明；以 deviceId 為 id，多台裝置不互相覆蓋） */
  deviceClaim(claim: DeviceClaim): Mutation {
    return { label: '登記我的另一台裝置', ops: [create('deviceClaim', claim.deviceId, { ...claim })] };
  },
  /**
   * 裝置身分（#59，id＝裝置 id）：只有公鑰、自簽與硬體證明憑證鏈；私鑰在安全晶片或加密區，不寫進紀錄。
   * 只能登記這台自己的身分（成員與裝置要一致）。
   */
  deviceIdentity(r: DeviceIdentity, me: { memberId: string; deviceId: string }): Mutation | string {
    if (r.member !== me.memberId || r.deviceId !== me.deviceId) return '只能登記這台裝置的身分金鑰';
    const fields: Record<string, unknown> = { member: r.member, deviceId: r.deviceId, devicePub: r.devicePub, sign: r.sign, agree: r.agree, hw: r.hw, at: r.at, sig: r.sig, strongBox: r.strongBox ?? null, attest: r.attest ?? null };
    return { label: r.hw ? '登記安全晶片身分金鑰' : '登記裝置身分金鑰', ops: [create('deviceIdentity', r.deviceId, fields)] };
  },
  /**
   * 全家共用的安全規則（#59）：新裝置需要硬體證明、信任的自架環境、仍然信任的未驗證裝置。任一成員可設，寫進變更紀錄同步給全家。
   * 信任的自架環境只有這台的同步目的地是自架（私有網段或標記為自架）時才能開啟；關閉隨時可以。
   */
  setHouseholdRule(s: SyncState, patch: Partial<HouseholdSecurityRule>, me: string | null, ctx: { selfHost: boolean; reason?: string }): Mutation | string {
    if (!me) return '加入家庭後才能設定';
    if (patch.trustedSelfHost === true && !ctx.selfHost) return '同步網址是家裡的私有網段（或標記為自架）才能開啟';
    const cur = normalizeHouseholdRule(getRow(s, 'householdRule', HOUSEHOLD_RULE_ID));
    const next = normalizeHouseholdRule({ ...cur, ...patch });
    const label = ctx.reason
      ?? (patch.requireAttestation !== undefined ? (next.requireAttestation ? '開啟「新裝置需要硬體證明」' : '關閉「新裝置需要硬體證明」')
        : patch.trustedSelfHost !== undefined ? (next.trustedSelfHost ? '開啟「信任的自架環境」' : '關閉「信任的自架環境」')
          : '更新仍然信任的裝置');
    const fields = { ...next, changedBy: me };
    const exists = !!getRow(s, 'householdRule', HOUSEHOLD_RULE_ID);
    return { label, ops: [exists ? patch_('householdRule', HOUSEHOLD_RULE_ID, fields) : create('householdRule', HOUSEHOLD_RULE_ID, fields)] };
  },
  /** 刪除這台的身分（離開「最高」）：之後家人改回 v2 封裝 */
  removeDeviceIdentity(deviceId: string): Mutation {
    return { label: '刪除裝置身分金鑰', ops: [del('deviceIdentity', deviceId)] };
  },
  /** 個人帳金鑰封裝給同一成員的其他裝置：只含收件裝置 id、公鑰與密文 */
  personalKeyGrants(grants: PersonalKeyGrant[]): Mutation {
    return { label: '轉交個人帳金鑰', ops: grants.map(grantOp) };
  },
  /** 這台裝置持有目前個人帳金鑰的證明（只有 HMAC，不含金鑰） */
  personalKeyProof(p: PersonalKeyProof): Mutation {
    return { label: '登記裝置金鑰證明', ops: [create('personalKeyProof', `${p.member}:${p.deviceId}`, { member: p.member, deviceId: p.deviceId, publicKey: p.publicKey, version: p.version, proof: p.proof, ...(p.name ? { name: p.name } : {}) })] };
  },
  // ── 通訊錄（issue 106）：一般聯絡人明文同步；私人與沒分享的成員卡用個人金鑰加密（家人裝置只看到密文） ──
  saveContact(s: SyncState, editingId: string | null, input: Partial<ContactFields> & { private?: boolean }, me: string | null, seal: ((v: ContactFields) => string) | null): Mutation | string {
    const f = cleanContact(input);
    const err = validateContact(f);
    if (err) return err;
    if (input.private && (!me || !seal)) return '這台裝置還沒有個人金鑰，不能存私人聯絡人';
    const prev = editingId ? getRow<ContactRow>(s, 'contact', editingId) : undefined;
    if (editingId && (!prev || prev.isDeleted)) return '找不到這位聯絡人';
    if (prev?.memberId) return '家人的聯絡方式由本人填寫';
    if (prev?.ownerUserId && prev.ownerUserId !== me) return '這是別人的私人聯絡人';
    const id = editingId ?? uuid();
    const label = editingId ? `編輯聯絡人「${f.name}」` : `新增聯絡人「${f.name}」`;
    // 私人：只存密文；明文欄位一律清空（從一般改成私人時把舊明文蓋掉）
    const fields: Record<string, unknown> = input.private
      ? { ownerUserId: me, sealed: seal!(f), ...Object.fromEntries(CONTACT_FIELDS.map((k) => [k, null])) }
      : { ownerUserId: null, sealed: null, ...Object.fromEntries(CONTACT_FIELDS.map((k) => [k, f[k] ?? null])) };
    if (!editingId) {
      // 新增時不寫多餘的 null 欄位
      for (const k of Object.keys(fields)) if (fields[k] === null) delete fields[k];
      return { label, ops: [create('contact', id, fields)], ids: { id } };
    }
    return { label, ops: [patch('contact', id, fields)], ids: { id } };
  },
  deleteContact(s: SyncState, id: string, me: string | null): Mutation | string {
    const r = getRow<ContactRow>(s, 'contact', id);
    if (!r || r.isDeleted) return '找不到這位聯絡人';
    if (r.memberId) return '家人的資料卡不能刪除';
    if (r.ownerUserId && r.ownerUserId !== me) return '這是別人的私人聯絡人';
    return { label: '刪除聯絡人', ops: [del('contact', id)] };
  },
  restoreContact(id: string): Mutation {
    return { label: '復原聯絡人', ops: [restore('contact', id)] };
  },
  /** 自己的成員卡：聯絡方式由本人填寫、本人決定是否分享給家人（預設不分享＝存密文） */
  saveMemberContact(s: SyncState, memberId: string, me: string | null, input: Partial<ContactFields>, share: boolean, seal: ((v: ContactFields) => string) | null): Mutation | string {
    if (!me || memberId !== me) return '只有本人可以修改自己的聯絡方式';
    const name = getRow<{ displayName: string }>(s, 'member', me)?.displayName ?? '我';
    const f = cleanContact({ ...input, name, category: 'family', emergency: false, links: [] });
    const err = validateContact(f);
    if (err) return err;
    if (!share && !seal) return '這台裝置還沒有個人金鑰，不能只存在自己這裡';
    const id = memberContactId(me);
    const info: Record<string, unknown> = Object.fromEntries(CONTACT_FIELDS.filter((k) => k !== 'name' && k !== 'category').map((k) => [k, share ? f[k] ?? null : null]));
    const fields: Record<string, unknown> = { memberId: me, shared: share, ownerUserId: share ? null : me, sealed: share ? null : seal!(f), ...info };
    const prev = getRow<ContactRow>(s, 'contact', id);
    return { label: share ? '更新我的聯絡方式（分享給家人）' : '更新我的聯絡方式（只有我看得到）', ops: [prev ? patch('contact', id, fields) : create('contact', id, fields)], ids: { id } };
  },

  // ── 電子寵物（issue 147）：每人一隻（id＝成員 id），存名字、部位、背景、領養時間；等級與生理狀態都推算、不存 ──
  /**
   * 領養或修改自己的寵物；level＝目前推算的等級（未解鎖的選項不能選）。
   * 領養後種類、名字、天生外型鎖定，只能換配件、特徵與背景；寵物過世後可以重新領養（舊的寫進紀念冊、等級從頭）。
   */
  savePet(s: SyncState, me: string | null, input: { name: string; parts: PetParts; scene: PetScene }, level: number, nowIso: string = new Date().toISOString()): Mutation | string {
    if (!me) return '請先加入家庭';
    if (!getRow(s, 'member', me)) return '找不到你的成員資料';
    const err = checkPet(input, level);
    if (err) return err;
    const prev = getRow<PetRow>(s, 'pet', me);
    const fields = { name: input.name.trim(), parts: { ...input.parts }, scene: { ...input.scene, props: [...input.scene.props] } };
    // 沒有或已軟刪除（成員曾被移除）：重新建立
    if (!prev || prev.isDeleted) return { label: `領養「${fields.name}」`, ops: [create('pet', me, { ...fields, adoptedAt: nowIso })], ids: { id: me } };
    const vitals = petVitalsOf(s, me, nowIso);
    if (vitals?.phase === 'dead') {
      const mid = uuid();
      const memorial = { memberId: me, name: prev.name, parts: prev.parts, adoptedAt: prev.adoptedAt ?? null, diedAt: vitals.diedAt, level: petViews(s, taipeiDate(nowIso)).find((v) => v.id === me)?.level.level ?? 1, days: petDays(prev.adoptedAt ?? prev.createdAt, vitals.diedAt!) };
      return { label: `領養「${fields.name}」`, ops: [create('petMemorial', mid, memorial), patch('pet', me, { ...fields, adoptedAt: nowIso, expSince: nowIso })], ids: { id: me, memorialId: mid } };
    }
    const lock = checkPetLock({ name: prev.name, parts: normalizePet(prev.parts, prev.scene).parts }, fields);
    if (lock) return lock;
    const changed: Record<string, unknown> = {};
    if (JSON.stringify(prev.parts) !== JSON.stringify(fields.parts)) changed.parts = fields.parts;
    if (JSON.stringify(prev.scene) !== JSON.stringify(fields.scene)) changed.scene = fields.scene;
    if (!Object.keys(changed).length) return '沒有變更';
    const label = changed.scene && !changed.parts ? '更換背景' : `更換「${fields.name}」的配件`;
    return { label, ops: [patch('pet', me, changed)], ids: { id: me } };
  },
  /**
   * 照顧寵物（任何家人都能照顧任何一隻）：只新增紀錄，效果由 petVitals 推算；fam＝當下的全家狀態快照。
   * 過世的不能照顧；每隻每天最多記 PET_CARE_DAILY_CAP 筆。
   */
  carePet(s: SyncState, me: string | null, petId: string, care: { kind: PetCareKind; food?: string }, fam: PetFam | null, nowIso: string = new Date().toISOString()): Mutation | string {
    if (!me || !getRow(s, 'member', me)) return '請先加入家庭';
    const p = getRow<PetRow>(s, 'pet', petId);
    if (!p || p.isDeleted) return '找不到這隻寵物';
    if (!PET_CARE_KINDS.includes(care.kind)) return '不支援的照顧方式';
    if (care.kind === 'feed' && !PET_FOODS.some(([k]) => k === care.food)) return '請選擇食物';
    if (petVitalsOf(s, petId, nowIso)?.phase === 'dead') return `「${p.name}」已經離開了`;
    const day = taipeiDate(nowIso);
    if (petCares(s, petId).filter((c) => taipeiDate(c.at) === day).length >= PET_CARE_DAILY_CAP) return '今天照顧夠多了';
    const id = uuid();
    const fields: Record<string, unknown> = { petId, kind: care.kind, at: nowIso, fam };
    if (care.kind === 'feed') fields.food = care.food;
    return { label: '照顧寵物', ops: [create('petCare', id, fields)], ids: { id } };
  },
  /** 帶寵物散步（issue 147）：只記步數與分鐘（不含位置），只能記自己的 */
  recordPetWalk(s: SyncState, me: string | null, input: { steps: number; minutes: number; date: string }, today: string): Mutation | string {
    if (!me || !getRow(s, 'member', me)) return '請先加入家庭';
    if (!getRow(s, 'pet', me)) return '先領養寵物才能帶出門';
    const steps = Math.round(input.steps);
    const minutes = Math.max(1, Math.round(input.minutes));
    const err = checkPetWalk({ steps, minutes, date: input.date }, today);
    if (err) return err;
    const id = uuid();
    return { label: `散步 ${steps.toLocaleString('en-US')} 步`, ops: [create('petWalk', id, { memberId: me, date: input.date, steps, minutes })], ids: { id } };
  },
  deletePetWalk(id: string): Mutation {
    return { label: '刪除散步紀錄', ops: [del('petWalk', id)] };
  },
  /** 復原寵物的變更：prev＝修改前（null＝剛領養，復原就是刪除）；memorialId＝重新領養時寫的紀念冊（一起刪掉） */
  undoPet(me: string, prev: { name: string; parts: PetParts; scene: PetScene; adoptedAt?: string | null; expSince?: string | null } | null, memorialId?: string): Mutation {
    if (!prev) return { label: '取消領養', ops: [del('pet', me)] };
    const fields: Record<string, unknown> = { name: prev.name, parts: prev.parts, scene: prev.scene };
    if (memorialId) { fields.adoptedAt = prev.adoptedAt ?? null; fields.expSince = prev.expSince ?? null; }
    return { label: '復原寵物', ops: [patch('pet', me, fields), ...(memorialId ? [del('petMemorial', memorialId)] : [])] };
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
  /**
   * 金鑰分享給家人（#93）：分享紀錄（不含金鑰）＋逐裝置封裝（只有密文）＋刪除舊版本封裝，同一個 operationId。
   * 只接受可分享的服務；紀錄欄位白名單，金鑰明文不可能被寫進來。
   */
  keyShare(plan: KeySharePlan): Mutation | string {
    const sh = plan.share;
    if (!isShareableService(sh.service)) return '這種金鑰不能分享';
    if (plan.shareId !== `${sh.service}:${sh.ownerDevice}`) return '分享紀錄不正確';
    if (plan.grants.some((g) => g.share !== plan.shareId || g.service !== sh.service || g.version !== sh.version || g.from !== sh.ownerDevice)) return '封裝紀錄不正確';
    if (!plan.changed) return '沒有需要更新的分享';
    const operationId = uuid();
    const ops: OpDraft[] = [create('keyShare', plan.shareId, { service: sh.service, owner: sh.owner, ownerDevice: sh.ownerDevice, ownerPub: sh.ownerPub, version: sh.version, hosts: [...sh.hosts], active: sh.active, operationId })];
    for (const id of plan.deleteGrants) ops.push(del('keyShareGrant', id));
    for (const g of plan.grants) {
      ops.push(create('keyShareGrant', keyShareGrantId(g.share, g.recipient, g.version), { share: g.share, service: g.service, version: g.version, recipient: g.recipient, recipientPub: g.recipientPub, from: g.from, fromPub: g.fromPub, sealed: g.sealed, operationId }));
    }
    const label = !sh.active ? '停止分享金鑰給家人' : plan.isNew ? '分享金鑰給家人' : '更新分享給家人的金鑰';
    return { label, ops };
  },
  /**
   * 移除本人的某台裝置（#45）：寫 deviceRevoke、從成員資料拿掉這台的公鑰，並附上新版個人帳金鑰的封裝。
   * 只能移除自己名下、不是目前這台的裝置；新金鑰本身不在紀錄裡。
   */
  revokeDevice(s: SyncState, input: { memberId: string; myDeviceId: string; deviceId: string; version: number; grants: PersonalKeyGrant[]; epoch?: number; upToSeq?: number }): Mutation | string {
    const me = getRow<{ devices?: Record<string, string> }>(s, 'member', input.memberId);
    if (!me) return '找不到你的成員資料';
    if (input.deviceId === input.myDeviceId) return '不能移除目前這台裝置';
    if (!me.devices?.[input.deviceId]) return '只能移除自己的裝置';
    if (input.grants.some((g) => g.member !== input.memberId || g.recipient === input.deviceId || g.version !== input.version)) return '金鑰封裝不正確';
    const { [input.deviceId]: _removed, ...rest } = me.devices;
    return {
      label: '移除裝置並更換個人帳金鑰',
      ops: [
        create('deviceRevoke', input.deviceId, { member: input.memberId, deviceId: input.deviceId, by: input.myDeviceId, version: input.version, publicKey: me.devices[input.deviceId], ...(input.epoch != null ? { epoch: input.epoch } : {}), ...(input.upToSeq != null ? { upToSeq: input.upToSeq } : {}) }),
        patch('member', input.memberId, { devices: rest }),
        ...input.grants.map(grantOp),
      ],
    };
  },
  /**
   * 換家庭金鑰與同步權杖（#52），一個 Mutation、同一個 operationId：
   * - 移除本人的裝置（revokeDevice）或移除成員（removeMember，他的每台裝置都寫 deviceRevoke）
   * - 新家庭金鑰封裝給其餘有效裝置（householdKeyGrant）與輪換摘要（householdRotation）
   * 紀錄裡只有裝置 id、公鑰、密文與版本；金鑰與權杖明文只在這台裝置。
   */
  rotateHouseholdKey(
    s: SyncState,
    input: {
      memberId: string;
      myDeviceId: string;
      epoch: number;
      rotation: string;
      grants: HouseholdKeyGrant[];
      /** 移除本人的另一台裝置（附新版個人帳金鑰封裝） */
      revoke?: { deviceId: string; upToSeq: number; personalVersion: number; personalGrants: PersonalKeyGrant[] };
      /** 移除成員（他的裝置 → 已收到的流水號） */
      removeMember?: { memberId: string; upToSeq: Record<string, number> };
    },
  ): Mutation | string {
    if (input.revoke && input.removeMember) return '一次只能移除一台裝置或一位成員';
    if (!input.rotation || input.epoch < 2) return '金鑰版本不正確';
    const operationId = `rotate:${input.rotation}`;
    const ops: OpDraft[] = [];
    const excluded = new Set<string>();
    let label = '';
    if (input.revoke) {
      const m = mutations.revokeDevice(s, { memberId: input.memberId, myDeviceId: input.myDeviceId, deviceId: input.revoke.deviceId, version: input.revoke.personalVersion, grants: input.revoke.personalGrants, epoch: input.epoch, upToSeq: input.revoke.upToSeq });
      if (typeof m === 'string') return m;
      excluded.add(input.revoke.deviceId);
      ops.push(...m.ops);
      label = '移除裝置並更換家庭金鑰';
    } else if (!input.removeMember) {
      // 只換金鑰（同時輪換被別台搶先、對方那次包含了要排除的裝置時再換一次）：已移除的裝置都不封裝
      for (const r of liveRows<{ deviceId: string }>(s, 'deviceRevoke')) excluded.add(r.deviceId);
      label = '更換家庭金鑰';
    } else {
      const target = getRow<{ devices?: Record<string, string> }>(s, 'member', input.removeMember!.memberId);
      if (!target) return '找不到這位成員';
      if (input.removeMember!.memberId === input.memberId) return '不能移除自己';
      ops.push(del('member', input.removeMember!.memberId));
      // issue 147 成員移除時寵物一起軟刪除
      const pet = getRow(s, 'pet', input.removeMember!.memberId);
      if (pet) ops.push(del('pet', input.removeMember!.memberId));
      for (const [deviceId, publicKey] of Object.entries(target.devices ?? {})) {
        excluded.add(deviceId);
        const upToSeq = input.removeMember!.upToSeq[deviceId] ?? 0;
        ops.push(create('deviceRevoke', deviceId, { member: input.removeMember!.memberId, deviceId, by: input.myDeviceId, publicKey, epoch: input.epoch, upToSeq }));
      }
      label = '移除成員並更換金鑰';
    }
    if (input.grants.some((g) => g.epoch !== input.epoch || g.rotation !== input.rotation || g.from !== input.myDeviceId || excluded.has(g.recipient))) return '金鑰封裝不正確';
    for (const g of input.grants) ops.push(create('householdKeyGrant', `${g.epoch}:${g.recipient}:${g.rotation}`, { ...g }));
    ops.push(create('householdRotation', input.rotation, { epoch: input.epoch, by: input.myDeviceId, revoked: [...excluded], removedMember: input.removeMember?.memberId ?? null, recipients: input.grants.map((g) => g.recipient) }));
    return { label, ops: ops.map((o) => (o.kind === 'create' ? { ...o, fields: { ...o.fields, operationId } } : o)), ids: { operationId } };
  },
  /** 換金鑰：把新金鑰分別包裝給每台裝置（用舊金鑰加密傳送，被移除的人沒有私鑰解不開） */
  keyGrants(grants: Array<{ epoch: number; recipient: string; from: string; wrapped: string }>): Mutation {
    return { label: '更換家庭金鑰', ops: grants.map((g) => create('keyring', `${g.epoch}:${g.recipient}`, g)) };
  },
  restoreMember(id: string): Mutation {
    return { label: '復原成員', ops: [restore('member', id)] };
  },
};

/** 只取帳目內容欄位（避免把畫面用的欄位寫進資料） */
function pickEntryFields(f: EntryFields): EntryFields {
  return { type: f.type, amount: f.amount, date: f.date, category: f.category, paymentMethod: f.paymentMethod, note: f.note, source: f.source, sourceRefId: f.sourceRefId };
}

/** 帳目資料列：個人帳只存加密內容與擁有者 */
function entryOp(id: string, raw: EntryFields, ownerUserId: string | null, seal: ((f: EntryFields) => string) | undefined, operationId: string | null): OpDraft {
  const fields = pickEntryFields(raw);
  if (ownerUserId) {
    if (!seal) throw new Error('無法加密個人帳');
    return create('ledgerEntry', id, { ownerUserId, sealed: seal(fields), operationId });
  }
  return create('ledgerEntry', id, { ownerUserId: null, ...fields, operationId });
}

export type { PurchaseLineRow };
