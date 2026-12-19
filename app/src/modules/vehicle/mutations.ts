import { inspectionDueFromMonth, inspectionMonthEnd, nextInspectionDue, validateInspectionEvery, validateInspectionMonth, type OpDraft } from '@home/shared';
import type { PlanEventLike } from '@home/shared';
import { NEEDS_ODOMETER, RECORD_LABEL, validateOdometer, validateRecord, type RecordType, type VehicleKind } from '@home/shared';
import { allBookings, vehiclesToMigrate, type BookingNoteRow, type BookingRow, type ClaimRow, type PolicyRow, type ServiceItemRow, type VehicleRecordRow, type VehicleRow } from './data';
import { checkBooking, formatSlot, installmentsFor, legacyVehicleDrafts, monthsFrom, POLICY_KIND_LABEL, renewalDraft, validateMadeMonth, validatePolicy, VEHICLE_SCHEMA, type BookingKind, type BillFrequency, type ClaimStatus, type PayPlan, type PolicyLike } from '@home/shared';
import { getRow, liveRows, SyncState } from '../../data/sync';
import { RETIRED_LABEL, type VehicleRetired, type VehicleUse } from '@home/shared';
import { pickBillFields } from '../ledger/bills';
import { create, patch, del, restore, uuid, type Mutation } from '../../data/mutationKit';
import { plansMutations } from '../plans/mutations';
import { entryOp } from '../ledger/mutations';

/**
 * 車輛管理的寫入：車輛與紀錄、保單、保養項目、共用車調配（issue 250 從 data/mutations.ts 搬來）。
 * 呼叫端一律用 data/mutations.ts 的 mutations（彙整所有模組）；模組內部可直接用本檔的物件。
 */
export const vehicleMutations = {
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
      if (rec && !rec.isDeleted) { ops.push(...vehicleMutations.deleteRecord(rec).ops); recordId = null; }
    } else if (oldBill && !oldBill.isDeleted) {
      ops.push(del('recurringBill', oldBill.id));
    }
    if (inst) {
      // 分期：保費改由固定支出每期記帳
    } else if (f.premium && f.premium > 0) {
      if (rec && !rec.isDeleted) {
        const m = vehicleMutations.updateRecord(v, rec, { date: f.startDate, odometer: rec.odometer, amount: f.premium, liters: null, fullTank: false, note: label, isRegularService: false });
        if (typeof m === 'string') return m;
        ops.push(...m.ops);
      } else {
        const m = vehicleMutations.addRecord(v, { type: 'Insurance', date: f.startDate, odometer: null, amount: f.premium, liters: null, fullTank: false, note: label, isRegularService: false, policyId: id }, memberId);
        if (typeof m === 'string') return m;
        ops.push(...m.ops);
        recordId = m.ids!.id;
      }
    } else if (rec && !rec.isDeleted) {
      ops.push(...vehicleMutations.deleteRecord(rec).ops);
      recordId = null;
    }
    ops.unshift(existing ? patch('vehiclePolicy', id, { ...f, recordId, billId }) : create('vehiclePolicy', id, { ...f, vehicleId: v.id, recordId, billId, renewedBy: null }));
    return { label: existing ? '更新保單' : `新增${POLICY_KIND_LABEL[f.kind]}`, ops, policyId: id };
  },
  /** 續保：沿用目前保單建立下一期（起訖日順延，其餘帶入可改）；舊保單標記已續保 */
  renewPolicy(s: SyncState, p: PolicyRow, v: VehicleRow, fields: Omit<PolicyLike, 'id' | 'vehicleId' | 'renewedBy'>, memberId: string | null): (Mutation & { policyId: string }) | string {
    const m = vehicleMutations.savePolicy(s, null, v, fields, memberId);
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
    const m = vehicleMutations.renewPolicy(s, p, v, fields, memberId);
    return typeof m === 'string' ? m : { ...m, endDate: d.endDate };
  },
  undoRenewPolicy(m: Mutation & { policyId: string }, oldId: string): Mutation {
    return { label: '復原續保', ops: [...m.ops.filter((o) => o.kind === 'create').map((o) => del(o.entity, o.entityId)), patch('vehiclePolicy', oldId, { renewedBy: null })] };
  },
  /** 刪除保單：保費紀錄與家計簿一併刪除；續保來的保單刪除時，舊保單恢復為目前有效 */
  deletePolicy(s: SyncState, p: PolicyRow): Mutation {
    const ops: OpDraft[] = [del('vehiclePolicy', p.id)];
    const rec = p.recordId ? getRow<VehicleRecordRow>(s, 'vehicleRecord', p.recordId) : undefined;
    if (rec && !rec.isDeleted) ops.push(...vehicleMutations.deleteRecord(rec).ops);
    // issue 165 分期的固定支出一起停用（軟刪除；已繳的期別與帳目保留）
    const bill = p.billId ? getRow<{ isDeleted: boolean }>(s, 'recurringBill', p.billId) : undefined;
    if (bill && !bill.isDeleted) ops.push(del('recurringBill', p.billId!));
    for (const old of liveRows<PolicyRow>(s, 'vehiclePolicy')) if (old.renewedBy === p.id) ops.push(patch('vehiclePolicy', old.id, { renewedBy: null }));
    return { label: '刪除保單', ops };
  },
  restorePolicy(s: SyncState, p: PolicyRow, previous: string[]): Mutation {
    const ops: OpDraft[] = [restore('vehiclePolicy', p.id)];
    const rec = p.recordId ? getRow<VehicleRecordRow>(s, 'vehicleRecord', p.recordId) : undefined;
    if (rec) ops.push(...vehicleMutations.restoreRecord(rec).ops);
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
      const m = vehicleMutations.addRecord(v, { type: 'Service', date: input.date, odometer: km, amount: input.amount, liters: null, fullTank: false, note, isRegularService: false, photo: input.photo ?? null }, memberId);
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
      const m = vehicleMutations.updateOdometer(v, km, now.slice(0, 10), confirmed);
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
    return plansMutations.linkTodo(s, { title: `${v.name}${u.label}`, date, source: { module: 'vehicle', kind: 'vehicle', id: `${v.id}:${u.key}`, label: `${v.name}・${u.label}` }, assignee: null, remind: 'Day1' });
  },
  /** 完成車輛待辦並記支出（金額選填）：記成對應類型的車輛紀錄，一併記入家計簿 */
  completeVehicleTodo(s: SyncState, e: PlanEventLike, occurrence: string, input: { amount: number | null; type: RecordType; date: string }, memberId: string | null): Mutation | string {
    const ops: OpDraft[] = [...plansMutations.completeTodo(e.id, occurrence, memberId).ops];
    const [vid, key] = e.source?.id?.split(':') ?? [];
    const v = vid ? getRow<VehicleRow>(s, 'vehicle', vid) : undefined;
    // 驗車待辦完成＝完成驗車：下次驗車日依週期往後推
    if (key === 'inspection' && v && !v.isDeleted && v.inspectionDue) {
      const m = vehicleMutations.completeInspection(v, input.date);
      if (typeof m !== 'string') ops.push(...m.ops);
    }
    // 續保待辦完成＝一鍵續保：金額當作新一期保費（不另記一筆）
    const pol = key === 'policy' && v && !v.isDeleted ? getRow<PolicyRow>(s, 'vehiclePolicy', e.source!.id!.split(':')[2]) : undefined;
    if (pol && !pol.isDeleted && !pol.renewedBy) {
      const m = vehicleMutations.quickRenewPolicy(s, pol, v!, memberId, input.amount || null);
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
      return { label: '完成待辦', ops };
    }
    if (input.amount) {
      if (!v || v.isDeleted) return '找不到這台車';
      const m = vehicleMutations.addRecord(v, { type: input.type, date: input.date, odometer: NEEDS_ODOMETER.includes(input.type) ? v.odometer : null, amount: input.amount, liters: null, fullTank: false, note: e.title.replace(v.name, ''), isRegularService: false }, memberId);
      if (typeof m === 'string') return m;
      ops.push(...m.ops);
    }
    return { label: '完成待辦', ops };
  },
};
