import { addDays, applyOp, emptyMaterialized, HlcClock, todayTaipei, type BillLike, type Op } from '@home/shared';
import { allOpenDues, billCandidates, billMonth, billReminders, billViews, estimateAmount, paymentViews, type BillFields } from '../src/modules/ledger/bills';
import { getRow } from '../src/data/sync';
import { dueViews } from '../src/data/history';
import type { VehicleRow } from '../src/modules/vehicle/data';
import { entryViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { candidates, myNotifications, rulesOf } from '../src/data/notifications';
import { suggestionsFor } from '../src/data/suggest';
import { runSuggestAction } from '../src/data/suggestActions';
import { liveRows, type SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const now = Date.now();
const today = todayTaipei(new Date(now));
const dad = { id: 'dad', role: 'Admin' as const };
const mom = { id: 'mom', role: 'Member' as const };
// 個人金鑰的替身：本人裝置解得開，別人的裝置（openOther）解不開
const seal = (v: unknown) => `S:${JSON.stringify(v)}`;
const open = <T,>(s: string): T | null => (s.startsWith('S:') ? (JSON.parse(s.slice(2)) as T) : null);
const openOther = <T,>(): T | null => null;

/** 3 天後截止的每月帳單（今天在提醒天數內） */
const fields = (over: Partial<BillFields> = {}): BillFields => {
  const due = addDays(today, 3);
  return {
    name: '電費', kind: 'Utility', category: 'utility', frequency: 'Custom', months: [Number(due.slice(5, 7))], dueDay: Number(due.slice(8, 10)), windowStart: null, dueOffset: 0,
    amount: 1200, estimate: false, remindDays: [7, 1], paymentMethod: null, vehicleId: null, policyId: null, taxKey: null, startDate: today, active: true, ...over,
  };
};
function home() {
  const d = device();
  d.run({ label: '模組', ops: ['inventory', 'ledger', 'plans', 'vehicle'].map((k) => ({ entity: 'module', entityId: k, kind: 'create', fields: { key: k, isEnabled: true } })) } as Mutation);
  return d;
}
const billOf = (d: ReturnType<typeof device>, me = 'dad', o: typeof open | typeof openOther = open) => billViews(d.s, me, o);

describe('固定支出（#81）', () => {
  it('已繳：記一筆支出＋繳費紀錄同一個 operationId；復原一起撤', () => {
    const d = home();
    d.run(mutations.saveBill(null, fields(), null));
    const b = billOf(d)[0];
    const due = addDays(today, 3);
    const m = d.run(mutations.payBill(b, due.slice(0, 7), { amount: 1350, date: today, paymentMethod: 'CreditCard' }, 'dad'));
    const entry = entryViews(d.s, 'dad', () => null).find((e) => e.source === 'Bill')!;
    expect(entry).toMatchObject({ amount: 1350, category: 'utility', paymentMethod: 'CreditCard', sourceRefId: b.id, operationId: m.ids!.operationId });
    const pays = paymentViews(d.s, 'dad', open);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ billId: b.id, amount: 1350, entryId: entry.id, operationId: m.ids!.operationId });
    // 已繳後不再提醒
    expect(billCandidates(billOf(d), pays, today, { quietFrom: null, quietTo: null, digestTime: '08:00' })).toEqual([]);
    d.run(mutations.undoCreates(m));
    expect(entryViews(d.s, 'dad', () => null).some((e) => e.source === 'Bill')).toBe(false);
    expect(paymentViews(d.s, 'dad', open)).toEqual([]);
  });

  it('上期估算：依上期金額帶入；沒有上期時要求輸入（建議卡改開輸入面板）', () => {
    const d = home();
    d.run(mutations.saveBill(null, fields({ amount: null, estimate: true }), null));
    const b = billOf(d)[0];
    expect(estimateAmount(b, [])).toBeNull();
    const sg = suggestionsFor(d.s, dad, now).find((s) => s.kind === 'bill')!;
    expect(sg.actions[0]).toMatchObject({ type: 'payBill', label: '標記已繳' });
    expect(runSuggestAction(d.s, sg, sg.actions[0], 'dad', today, (m) => d.run(m))).toEqual({ kind: 'open', href: `/ledger/bills?pay=${b.id}:${sg.ref.period}` });
    d.run(mutations.payBill(b, '2000-01', { amount: 980, date: today, paymentMethod: 'Bank' }, 'dad'));
    expect(estimateAmount(b, paymentViews(d.s, 'dad', open))).toBe(980);
  });

  it('建議卡一鍵「標記已繳」：帶入固定金額與上次付款方式，可復原', () => {
    const d = home();
    d.run(mutations.saveBill(null, fields({ paymentMethod: 'MobilePay' }), null));
    const sg = suggestionsFor(d.s, dad, now).find((s) => s.kind === 'bill')!;
    const r = runSuggestAction(d.s, sg, sg.actions[0], 'dad', today, (m) => d.run(m));
    expect(r).toMatchObject({ kind: 'write', message: '已繳「電費」NT$ 1,200，已記入家計簿' });
    expect(entryViews(d.s, 'dad', () => null).find((e) => e.source === 'Bill')).toMatchObject({ amount: 1200, paymentMethod: 'MobilePay' });
    expect(suggestionsFor(d.s, dad, now).some((s) => s.kind === 'bill')).toBe(false);
    if (typeof r !== 'string' && r.kind === 'write') d.run(r.undo);
    expect(suggestionsFor(d.s, dad, now).some((s) => s.kind === 'bill')).toBe(true);
  });

  it('略過這期：逾期提醒不再出現，可復原', () => {
    const d = home();
    const past = addDays(today, -3);
    d.run(mutations.saveBill(null, fields({ months: [Number(past.slice(5, 7))], dueDay: Number(past.slice(8, 10)), startDate: addDays(today, -40) }), null));
    const b = billOf(d)[0];
    const st = { quietFrom: null, quietTo: null, digestTime: '08:00' };
    const c = billCandidates([b], [], today, st, null);
    expect(c[0]).toMatchObject({ category: 'Bill', title: '電費已逾期 3 天', key: `bill:${b.id}:${past.slice(0, 7)}:over` });
    const m = d.run(mutations.skipBillPeriod(b, past.slice(0, 7), today));
    expect(billCandidates([b], paymentViews(d.s, 'dad', open), today, st, null).filter((x) => x.due! < today)).toEqual([]);
    d.run(mutations.undoCreates(m));
    expect(billCandidates([b], paymentViews(d.s, 'dad', open), today, st, null)[0].title).toBe('電費已逾期 3 天');
  });

  it('個人帳隔離：帳單、繳費、帳目都加密；只有本人裝置看得到與提醒', () => {
    const d = home();
    d.run(mutations.saveBill(null, fields({ name: '我的保險', category: 'insurance' }), 'dad', seal));
    const row = liveRows<{ ownerUserId: string; sealed: string; name: string | null }>(d.s, 'recurringBill')[0];
    expect(row).toMatchObject({ ownerUserId: 'dad', name: null });
    expect(billOf(d, 'dad', open)).toHaveLength(1);
    expect(billOf(d, 'mom', open)).toEqual([]);
    expect(billOf(d, 'dad', openOther)).toEqual([]);
    // 通知：本人看得到（解得開）；家人的裝置沒有
    expect(myNotifications(d.s, dad, today, new Date(now).toISOString(), undefined, open).some((n) => n.category === 'Bill')).toBe(true);
    expect(myNotifications(d.s, mom, today, new Date(now).toISOString(), undefined, open).some((n) => n.category === 'Bill')).toBe(false);
    expect(myNotifications(d.s, dad, today, new Date(now).toISOString()).some((n) => n.category === 'Bill')).toBe(false);
    const b = billOf(d)[0];
    d.run(mutations.payBill(b, addDays(today, 3).slice(0, 7), { amount: 3000, date: today, paymentMethod: 'Bank' }, 'dad', seal));
    const pay = liveRows<{ ownerUserId: string; sealed: string; billId?: string }>(d.s, 'billPayment')[0];
    expect(pay.ownerUserId).toBe('dad');
    expect(pay.billId).toBeUndefined();
    expect(entryViews(d.s, 'mom', () => null).some((e) => e.source === 'Bill')).toBe(false);
    expect(paymentViews(d.s, 'dad', open)[0]).toMatchObject({ amount: 3000 });
    expect(mutations.saveBill(null, fields(), 'dad')).toBe('無法加密個人帳');
  });

  it('牌照稅連車輛：已繳同時建車輛稅費紀錄；車輛不重複提醒牌照稅', () => {
    const d = home();
    const v = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: null, plate: '', kind: 'Gasoline', odometer: 1000, inspectionDue: null, displacement: 1798, use: 'private' }, today));
    const vid = v.ids!.id;
    const vehicleTax = () => candidates(d.s, rulesOf(d.s), addDays(`${today.slice(0, 4)}-04-30`, -5)).filter((n) => n.key.startsWith(`veh:${vid}:licenseTax`));
    expect(vehicleTax()).toHaveLength(1);
    d.run(mutations.saveBill(null, fields({ name: '家用車牌照稅', kind: 'Tax', category: 'tax', taxKey: 'licenseTax', vehicleId: vid, frequency: 'Yearly', months: [4], dueDay: 30, windowStart: 1, amount: 7120, startDate: '2000-01-01' }), null));
    expect(vehicleTax()).toEqual([]);
    const b = billOf(d)[0];
    const m = d.run(mutations.payBill(b, '2027-04', { amount: 7120, date: today, paymentMethod: 'Cash' }, 'dad', undefined, { id: vid, name: '家用車' }));
    const rec = liveRows<{ type: string; amount: number; operationId: string; ledgerEntryId: string }>(d.s, 'vehicleRecord')[0];
    expect(rec).toMatchObject({ type: 'Tax', amount: 7120, operationId: m.ids!.operationId, ledgerEntryId: m.ids!.entryId });
    expect(mutations.saveVehicle(null, { name: 'x', model: '', year: null, plate: '', kind: 'Gasoline', odometer: 0, inspectionDue: null, displacement: 0 }, today)).toMatch(/排氣量/);
  });

  it('到期頁：設了共用牌照稅帳單的車不重複列牌照稅（同通知中心）；帳單暫停時改回車輛提醒', () => {
    const d = home();
    const vid = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: null, plate: '', kind: 'Gasoline', odometer: 1000, inspectionDue: null, displacement: 1798, use: 'private' }, today)).ids!.id as string;
    const day = '2027-04-20';
    const tax = () => dueViews(d.s, day).filter((x) => x.vehicle?.upcoming.kind === 'licenseTax').length;
    expect(tax()).toBe(1);
    d.run(mutations.saveBill(null, fields({ name: '家用車牌照稅', kind: 'Tax', category: 'tax', taxKey: 'licenseTax', vehicleId: vid, frequency: 'Yearly', months: [4], dueDay: 30, windowStart: 1, amount: 7120, startDate: '2000-01-01' }), null));
    expect(tax()).toBe(0);
    d.run(mutations.pauseBill(billOf(d)[0], false) as Mutation);
    expect(tax()).toBe(1);
  });

  it('issue 165-B：綁的車已出售或刪除時，帳單不提醒、不列待繳；恢復使用照常；帳單的暫停不動', () => {
    const d = home();
    const vid = d.run(mutations.saveVehicle(null, { name: '家用車', model: '', year: null, plate: '', kind: 'Gasoline', odometer: 1000, inspectionDue: null, displacement: 1798, use: 'private' }, today)).ids!.id as string;
    d.run(mutations.saveBill(null, fields({ name: '家用車燃料費', kind: 'Tax', category: 'tax', vehicleId: vid }), null));
    d.run(mutations.saveBill(null, fields({ name: '電費' }), null));
    const S = { quietFrom: null, quietTo: null, digestTime: '08:00' };
    const names = () => allOpenDues(billOf(d), [], today).map((x) => x.bill.name);
    expect(names()).toEqual(['家用車燃料費', '電費']);
    const v = () => getRow<VehicleRow>(d.s, 'vehicle', vid)!;
    const retire = d.run(mutations.retireVehicle(v(), 'sold', today));
    expect(billOf(d).find((b) => b.vehicleId === vid)).toMatchObject({ active: true, vehicleOff: '車輛已出售' });
    expect(names()).toEqual(['電費']);
    expect(billCandidates(billOf(d), [], today, S).map((n) => n.title).join()).not.toMatch(/燃料費/);
    expect(billMonth(billOf(d), [], addDays(today, 3).slice(0, 7), today).map((x) => x.bill.name)).toEqual(['電費']);
    d.run(retire.undo);
    expect(names()).toEqual(['家用車燃料費', '電費']);
    d.run(mutations.deleteVehicle(vid));
    expect(billOf(d).find((b) => b.vehicleId === vid)?.vehicleOff).toBe('車輛已刪除');
    expect(names()).toEqual(['電費']);
  });

  it('驗證在 mutations；推播預排：前 7 天、前 1 天、逾期各一次', () => {
    expect(mutations.saveBill(null, fields({ name: '' }), null)).toBe('請輸入名稱');
    expect(mutations.saveBill(null, fields({ amount: null, estimate: false }), null)).toMatch(/請輸入金額/);
    const d = home();
    d.run(mutations.saveBill(null, fields({ months: [Number(addDays(today, 10).slice(5, 7))], dueDay: Number(addDays(today, 10).slice(8, 10)) }), null));
    const r = billReminders(billOf(d), [], now, { quietFrom: null, quietTo: null, digestTime: '08:00' }, 14, null);
    expect(r.map((x) => x.key.split(':').pop())).toEqual(['7', '1', 'over']);
    expect(r[0]).toMatchObject({ category: 'Bill', url: expect.stringContaining('/ledger/bills?pay=') });
  });

  it('暫停不提醒；刪除可復原', () => {
    const d = home();
    const m = d.run(mutations.saveBill(null, fields(), null));
    const b = billOf(d)[0];
    d.run(mutations.pauseBill(b, false));
    expect(billCandidates(billOf(d), [], today, { quietFrom: null, quietTo: null, digestTime: '08:00' }, null)).toEqual([]);
    d.run(mutations.deleteBill(m.billId));
    expect(billOf(d)).toEqual([]);
    d.run(mutations.restoreBill(m.billId));
    expect(billOf(d)[0]).toMatchObject({ active: false } as Partial<BillLike>);
  });
});
