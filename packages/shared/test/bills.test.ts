import { describe, expect, it } from 'vitest';
import {
  BILL_TEMPLATES, billDueText, fixedReminders, licenseTaxPlan, billMonths, billStatus, buildSuggestions, estimateAmount, fuelFeeFor, licenseTaxFor, monthBills, monthBillSummary, monthsFrom, nextOccurrence,
  occurrenceOf, occurrencesBetween, officeCalendar, openDues, remindDates, remindStage, shiftDue, TAX_SCHEDULE, validateBill, type BillLike, type BillPaymentLike, type NotifyCandidate,
} from '../src';

const bill = (over: Partial<BillLike> = {}): BillLike => ({
  id: 'b1', name: '電費', kind: 'Utility', category: 'utility', frequency: 'Monthly', months: [], dueDay: 15, windowStart: null, dueOffset: 0,
  amount: 1000, estimate: false, remindDays: [7, 1], startDate: '2026-01-01', active: true, ...over,
});
const pay = (period: string, amount: number | null, over: Partial<BillPaymentLike> = {}): BillPaymentLike => ({ billId: 'b1', period, paidAt: `${period}-15`, amount, entryId: 'e', ...over });

// 2026 年辦公日曆片段：週末放假、11/30（一）上班、12/25 放假（行憲紀念日）
const cal2026 = officeCalendar([
  { date: '2026-04-04', holiday: true, note: '兒童節' },
  { date: '2026-04-05', holiday: true, note: '清明節' },
  { date: '2026-04-30', holiday: false, note: '' },
  { date: '2026-05-31', holiday: true, note: '星期日' },
  { date: '2026-06-01', holiday: false, note: '' },
  { date: '2026-11-15', holiday: true, note: '星期日' },
  { date: '2026-11-16', holiday: false, note: '' },
  { date: '2026-11-30', holiday: false, note: '' },
  { date: '2026-12-25', holiday: true, note: '行憲紀念日' },
  { date: '2026-12-26', holiday: true, note: '星期六' },
  { date: '2026-12-27', holiday: true, note: '星期日' },
]);

describe('各週期的期別與截止日', () => {
  it('每月：每月 15 日；31 日在小月取月底', () => {
    expect(occurrencesBetween(bill(), '2026-11-01', '2027-01-31').map((o) => o.rawDue)).toEqual(['2026-11-15', '2026-12-15', '2027-01-15']);
    expect(occurrencesBetween(bill({ dueDay: 31 }), '2027-02-01', '2027-04-30').map((o) => o.rawDue)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('每兩個月：單月與雙月', () => {
    const odd = bill({ frequency: 'BiMonthly', months: monthsFrom('BiMonthly', 1) });
    const even = bill({ frequency: 'BiMonthly', months: monthsFrom('BiMonthly', 2) });
    expect(billMonths(odd)).toEqual([1, 3, 5, 7, 9, 11]);
    expect(billMonths(even)).toEqual([2, 4, 6, 8, 10, 12]);
    expect(occurrencesBetween(odd, '2026-10-01', '2027-02-28').map((o) => o.period)).toEqual(['2026-11', '2027-01']);
    expect(occurrencesBetween(even, '2026-10-01', '2027-02-28').map((o) => o.period)).toEqual(['2026-10', '2026-12', '2027-02']);
  });
  it('每季、每半年、每年（指定月份）、指定月份清單', () => {
    expect(monthsFrom('Quarterly', 2)).toEqual([2, 5, 8, 11]);
    expect(monthsFrom('HalfYear', 3)).toEqual([3, 9]);
    const q = bill({ frequency: 'Quarterly', months: [2, 5, 8, 11], dueDay: 10, windowStart: 1 });
    expect(occurrencesBetween(q, '2026-06-01', '2027-03-01').map((o) => o.rawDue)).toEqual(['2026-08-10', '2026-11-10', '2027-02-10']);
    const y = bill({ frequency: 'Yearly', months: [11], dueDay: 30, windowStart: 1 });
    expect(occurrencesBetween(y, '2026-01-01', '2027-12-31').map((o) => [o.from, o.rawDue])).toEqual([['2026-11-01', '2026-11-30'], ['2027-11-01', '2027-11-30']]);
    const c = bill({ frequency: 'Custom', months: [9, 2], dueDay: 5 });
    expect(occurrencesBetween(c, '2026-01-01', '2026-12-31').map((o) => o.rawDue)).toEqual(['2026-02-05', '2026-09-05']);
  });
  it('國民年金：每 2 個月一期，次次月底截止（11–12 月 → 隔年 2 月底）', () => {
    const t = TAX_SCHEDULE.nationalPension;
    const p = bill({ frequency: t.frequency, months: t.months, dueDay: t.dueDay, dueOffset: t.dueOffset });
    expect(occurrenceOf(p, '2026-01').rawDue).toBe('2026-04-30');
    expect(occurrenceOf(p, '2026-11').rawDue).toBe('2027-02-28');
    expect(occurrencesBetween(p, '2026-12-01', '2027-03-31').map((o) => o.period)).toEqual(['2026-09', '2026-11']);
  });
  it('營業稅：單月 15 日；健保自付次月底', () => {
    const v = TAX_SCHEDULE.businessTax;
    expect(occurrencesBetween(bill({ frequency: v.frequency, months: v.months, dueDay: v.dueDay }), '2026-01-01', '2026-12-31').map((o) => o.rawDue.slice(5))).toEqual(['01-15', '03-15', '05-15', '07-15', '09-15', '11-15']);
    const h = TAX_SCHEDULE.healthInsurance;
    expect(occurrenceOf(bill({ frequency: h.frequency, months: h.months, dueDay: h.dueDay, dueOffset: h.dueOffset }), '2026-12').rawDue).toBe('2027-01-31');
  });
  it('稅費日期：牌照稅 4/1–4/30、綜所稅與房屋稅 5 月、燃料費 7 月、地價稅 11/1–11/30', () => {
    expect([TAX_SCHEDULE.licenseTax, TAX_SCHEDULE.incomeTax, TAX_SCHEDULE.houseTax, TAX_SCHEDULE.fuelFee, TAX_SCHEDULE.landTax].map((t) => `${t.months[0]}/${t.windowStart}–${t.months[0]}/${t.dueDay}`))
      .toEqual(['4/1–4/30', '5/1–5/31', '5/1–5/31', '7/1–7/31', '11/1–11/30']);
    for (const t of Object.values(TAX_SCHEDULE)) expect(t.source.length).toBeGreaterThan(10);
  });
});

describe('假日順延', () => {
  it('週末與國定假日順延到下一個上班日；上班日不動', () => {
    expect(shiftDue('2026-11-15', cal2026)).toEqual({ date: '2026-11-16', shifted: true, unknown: false });
    expect(shiftDue('2026-12-25', cal2026)).toEqual({ date: '2026-12-28', shifted: true, unknown: false });
    expect(shiftDue('2026-11-30', cal2026)).toEqual({ date: '2026-11-30', shifted: false, unknown: false });
  });
  it('沒有該年度的日曆：不順延並標示', () => {
    expect(shiftDue('2027-05-15', cal2026)).toEqual({ date: '2027-05-15', shifted: false, unknown: true });
    expect(shiftDue('2026-11-15', null).unknown).toBe(true);
  });
  it('文字：期間與順延', () => {
    const y = bill({ frequency: 'Yearly', months: [5], dueDay: 31, windowStart: 1 });
    const d = openDues(y, [], '2026-05-20', cal2026)[0];
    expect(d.due).toBe('2026-06-01');
    expect(billDueText(d)).toBe('5/1–5/31・遇假日順延到 6/1');
  });
});

describe('待繳、狀態與提醒階段', () => {
  it('逾期持續列出直到已繳或略過；另加下一期', () => {
    const b = bill({ startDate: '2026-09-01' });
    const dues = openDues(b, [pay('2026-09', 1000)], '2026-11-20', cal2026);
    expect(dues.map((d) => [d.period, d.status])).toEqual([['2026-10', 'overdue'], ['2026-11', 'overdue'], ['2026-12', 'later']]);
    const after = openDues(b, [pay('2026-09', 1000), pay('2026-10', null, { skipped: true, entryId: null }), pay('2026-11', 1000)], '2026-11-20', cal2026);
    expect(after.map((d) => d.period)).toEqual(['2026-12']);
  });
  it('順延到今天以後的不算逾期；暫停的不列', () => {
    const b = bill({ startDate: '2026-11-01' });
    expect(openDues(b, [], '2026-11-16', cal2026)[0]).toMatchObject({ period: '2026-11', due: '2026-11-16', status: 'today' });
    expect(openDues(bill({ active: false }), [], '2026-11-16', cal2026)).toEqual([]);
  });
  it('起算日以前的期別不算', () => {
    expect(openDues(bill({ startDate: '2026-11-20' }), [], '2026-11-25', cal2026).map((d) => d.period)).toEqual(['2026-12']);
  });
  it('狀態與提醒階段（預設前 7 天、前 1 天，過了截止日＝逾期）', () => {
    expect(billStatus('2026-12-15', '2026-12-01', [7, 1])).toBe('later');
    expect(billStatus('2026-12-15', '2026-12-08', [7, 1])).toBe('soon');
    expect(billStatus('2026-12-15', '2026-12-15', [7, 1])).toBe('today');
    expect(billStatus('2026-12-15', '2026-12-16', [7, 1])).toBe('overdue');
    expect(remindStage('2026-12-15', '2026-12-07', [7, 1])).toBeNull();
    expect(remindStage('2026-12-15', '2026-12-08', [7, 1])).toBe('7');
    expect(remindStage('2026-12-15', '2026-12-14', [7, 1])).toBe('1');
    expect(remindStage('2026-12-15', '2026-12-15', [7, 1])).toBe('1');
    expect(remindStage('2026-12-15', '2026-12-16', [7, 1])).toBe('over');
    expect(remindDates('2026-12-15', [7, 1])).toEqual([{ stage: '7', date: '2026-12-08' }, { stage: '1', date: '2026-12-14' }, { stage: 'over', date: '2026-12-16' }]);
  });
  it('下一期：已繳也顯示', () => {
    expect(nextOccurrence(bill(), '2026-11-16', cal2026)?.rawDue).toBe('2026-12-15');
  });
});

describe('上期估算與月合計', () => {
  it('固定金額；依上期估算取最近一期已繳金額；沒有上期用預設，都沒有＝要輸入', () => {
    expect(estimateAmount(bill(), [])).toBe(1000);
    const e = bill({ estimate: true, amount: null });
    expect(estimateAmount(e, [])).toBeNull();
    expect(estimateAmount(e, [pay('2026-09', 1800), pay('2026-10', 2100), pay('2026-11', null, { skipped: true })])).toBe(2100);
    expect(estimateAmount(bill({ estimate: true, amount: 900 }), [])).toBe(900);
    expect(estimateAmount(e, [{ ...pay('2026-10', 500), billId: 'other' }])).toBeNull();
  });
  it('本月合計：已繳＋待繳估算，略過不算；待繳數', () => {
    const list = monthBills([bill({ startDate: '2026-11-01' }), bill({ id: 'b2', name: '水費', amount: null, estimate: true, startDate: '2026-11-01' })], [pay('2026-11', 1200)], '2026-11', '2026-11-20', cal2026);
    expect(list.map((d) => [d.bill.name, d.status, d.amount])).toEqual([['水費', 'overdue', null], ['電費', 'paid', 1200]]);
    expect(monthBillSummary(list)).toEqual({ total: 1200, pending: 1, unknownAmount: 1 });
  });
});

describe('牌照稅與燃料費估算', () => {
  it('自用小客車依排氣量（1,798cc、2,000cc）', () => {
    expect(licenseTaxFor({ kind: 'Gasoline', cc: 1798 })).toBe(7120);
    expect(licenseTaxFor({ kind: 'Hybrid', cc: 2000 })).toBe(11230);
    expect(fuelFeeFor({ kind: 'Gasoline', cc: 1798 })).toBe(4800);
    expect(fuelFeeFor({ kind: 'Gasoline', cc: 2400 })).toBe(6180);
  });
  it('營業用、機車、電動車、沒填排氣量', () => {
    expect(licenseTaxFor({ kind: 'Gasoline', cc: 1798, use: 'business' })).toBe(3060);
    expect(fuelFeeFor({ kind: 'Gasoline', cc: 1798, use: 'business' })).toBeNull();
    expect(licenseTaxFor({ kind: 'Motorcycle', cc: 125 })).toBe(0);
    expect(licenseTaxFor({ kind: 'Motorcycle', cc: 300 })).toBe(1620);
    expect(fuelFeeFor({ kind: 'Motorcycle', cc: 125 })).toBe(450);
    expect(licenseTaxFor({ kind: 'EV', cc: null })).toBe(0);
    expect(fuelFeeFor({ kind: 'EV', cc: null })).toBe(0);
    expect(licenseTaxFor({ kind: 'Gasoline', cc: null })).toBeNull();
  });
});

describe('公路養管費（原燃料費）級距邊界（2026-12-02 查證）', () => {
  it.each([
    [500, 2160], [501, 2880], [600, 2880], [601, 4320], [1200, 4320], [1201, 4800], [1800, 4800], [1801, 6180], [2400, 6180],
    [2401, 7200], [3000, 7200], [3001, 8640], [3600, 8640], [3601, 9810], [4200, 9810],
  ])('%i cc → %i 元', (cc, fee) => expect(fuelFeeFor({ kind: 'Gasoline', cc })).toBe(fee));
  it('名稱改公路養管費並保留原名', () => {
    expect(TAX_SCHEDULE.fuelFee.name).toBe('公路養管費（原汽車燃料使用費）');
    expect(TAX_SCHEDULE.healthInsurance.source).toMatch(/依繳款單為準/);
  });
});

describe('牌照稅邊界與營業用兩期', () => {
  it.each([[1200, 4320], [1201, 7120], [1800, 7120], [1801, 11230], [2400, 11230], [2401, 15210]])('自用 %i cc → %i 元', (cc, tax) => expect(licenseTaxFor({ kind: 'Gasoline', cc })).toBe(tax));
  it('自用 4 月一期全年；營業用 4/1–4/30、10/1–10/31 兩期各半年', () => {
    expect(licenseTaxPlan({ kind: 'Gasoline', cc: 1798 })).toEqual({ frequency: 'Yearly', months: [4], dueDay: 30, windowStart: 1, amount: 7120 });
    const biz = licenseTaxPlan({ kind: 'Gasoline', cc: 1798, use: 'business' });
    expect(biz).toEqual({ frequency: 'HalfYear', months: [4, 10], dueDay: 31, windowStart: 1, amount: 1530 });
    const b = bill({ ...biz, startDate: '2026-01-01' });
    expect(occurrencesBetween(b, '2026-01-01', '2026-12-31').map((o) => [o.from, o.rawDue])).toEqual([['2026-04-01', '2026-04-30'], ['2026-10-01', '2026-10-31']]);
    expect(licenseTaxPlan({ kind: 'Gasoline', cc: null, use: 'business' }).amount).toBeNull();
  });
  it('車輛固定提醒：營業用車 10 月也提醒', () => {
    const v = { id: 'v', name: '貨車', kind: 'Gasoline' as const, odometer: 0, odometerAt: '2026-01-01', serviceEveryKm: null, serviceEveryMonths: null, lastServiceKm: null, lastServiceDate: null, insuranceExpiry: null, inspectionDue: null };
    expect(fixedReminders({ ...v, use: 'business' }, '2026-06-01').find((r) => r.key === 'licenseTax')).toMatchObject({ date: '2026-10-31', window: '10/1–10/31' });
    expect(fixedReminders(v, '2026-06-01').find((r) => r.key === 'licenseTax')).toMatchObject({ date: '2027-04-30', window: '4/1–4/30' });
    expect(fixedReminders({ ...v, use: 'business' }, '2026-11-01').find((r) => r.key === 'licenseTax')!.date).toBe('2027-04-30');
  });
});

describe('範本與驗證', () => {
  it('範本涵蓋生活、保險、國民年金、稅費、營業稅；車險不重複建立', () => {
    const keys = BILL_TEMPLATES.map((t) => t.key);
    for (const k of ['electricity', 'water', 'gas', 'telecom', 'management', 'rent', 'tuition', 'subscription', 'healthInsurance', 'lifeInsurance', 'medicalInsurance', 'fireInsurance', 'nationalPension', 'licenseTax', 'incomeTax', 'houseTax', 'fuelFee', 'landTax', 'businessTax', 'smallBusinessTax']) expect(keys).toContain(k);
    expect(keys.some((k) => /car|vehicleInsurance/.test(k))).toBe(false);
    for (const t of BILL_TEMPLATES) expect(validateBill({ ...t, amount: t.estimate ? null : 100, remindDays: [7, 1] })).toBeNull();
  });
  it('驗證', () => {
    expect(validateBill(bill({ name: ' ' }))).toBe('請輸入名稱');
    expect(validateBill(bill({ frequency: 'Yearly', months: [] }))).toBe('請選擇月份');
    expect(validateBill(bill({ dueDay: 32 }))).toMatch(/截止日/);
    expect(validateBill(bill({ amount: null, estimate: false }))).toMatch(/請輸入金額/);
    expect(validateBill(bill({ windowStart: 20 }))).toMatch(/起日/);
  });
});

describe('主動提醒：繳費建議', () => {
  it('繳費通知 → 建議卡「標記已繳」；個人帳的標記 personal', () => {
    const n: NotifyCandidate = { key: 'bill:b1:2026-12:1', category: 'Bill', title: '電費明天截止', body: '12/15 截止・NT$ 1,000', action: 'payBill', actionLabel: '標記已繳', date: '2026-12-14', due: '2026-12-15', owners: ['me'], ref: { billId: 'b1', period: '2026-12', personal: '1' } };
    const [s] = buildSuggestions({ today: '2026-12-14', notices: [n], shoppingItemIds: [] });
    expect(s).toMatchObject({ kind: 'bill', module: 'ledger', source: 'bill:b1:2026-12', personal: true });
    expect(s.actions.map((a) => a.type)).toEqual(['payBill', 'open']);
  });
});
