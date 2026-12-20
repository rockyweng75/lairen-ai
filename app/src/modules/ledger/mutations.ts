import { type OpDraft } from '@home/shared';
import { type EntryFields, type EntryView } from './data';
import { liveRows, SyncState } from '../../data/sync';
import { billPaymentId, billPeriodLabel, validateBill, type BillLike } from '@home/shared';
import { pickBillFields, type BillFields, type PaymentFields } from './bills';
import { create, patch, del, restore, uuid, type Mutation } from '../../data/mutationKit';

/**
 * 家計簿的寫入：帳目、固定支出（issue 250 從 data/mutations.ts 搬來）。
 * 呼叫端一律用 data/mutations.ts 的 mutations（彙整所有模組）；模組內部可直接用本檔的物件。
 */
/** 只取帳目內容欄位（避免把畫面用的欄位寫進資料） */
export function pickEntryFields(f: EntryFields): EntryFields {
  return { type: f.type, amount: f.amount, date: f.date, category: f.category, paymentMethod: f.paymentMethod, note: f.note, source: f.source, sourceRefId: f.sourceRefId };
}

/** 帳目資料列：個人帳只存加密內容與擁有者 */
export function entryOp(id: string, raw: EntryFields, ownerUserId: string | null, seal: ((f: EntryFields) => string) | undefined, operationId: string | null): OpDraft {
  const fields = pickEntryFields(raw);
  if (ownerUserId) {
    if (!seal) throw new Error('無法加密個人帳');
    return create('ledgerEntry', id, { ownerUserId, sealed: seal(fields), operationId });
  }
  return create('ledgerEntry', id, { ownerUserId: null, ...fields, operationId });
}

export const ledgerMutations = {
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
    const m = ledgerMutations.saveBill(b, { ...b, active }, b.ownerUserId ?? null, seal);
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
};
