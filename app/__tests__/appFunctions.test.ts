import { answerAppFn, applyOp, buildAppFnSnapshot, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { appFnSource } from '../src/data/appFunctions';
import type { BillFields } from '../src/modules/ledger/bills';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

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
const today = '2026-12-15';
const call = { caller: 'gemini', at: '2026-12-15T08:00:00.000Z', id: 'c1' };

describe('issue 111 手機 AI 快照（App 端）', () => {
  const d = device();
  d.run(mutations.toggleModule(d.s, 'plans', true));
  d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: 2, trackExpiry: false, defaultLocationId: null, tags: ['紙類'], initial: { quantity: 4, unit: '包', expiryDate: null, locationId: null } }));
  d.run(mutations.addEntry({ type: 'Expense', amount: 320, date: today, category: 'dining', paymentMethod: 'Cash', note: '午餐', source: 'Manual', sourceRefId: null }, null));
  d.run(mutations.addEntry({ type: 'Expense', amount: 999, date: today, category: 'dining', paymentMethod: 'Cash', note: '私房午餐', source: 'Manual', sourceRefId: null }, 'me', () => 'sealed'));
  d.run(mutations.savePlan(null, { kind: 'Event', title: '看牙醫', startDate: '2026-12-20', endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }) as Mutation);
  const src = appFnSource(d.s, today, 'm');

  it('庫存、搜尋、近期行程都整理進來；個人帳不讀', () => {
    expect(src.stock).toEqual([{ name: '衛生紙', qty: 4, unit: '包', place: null, tags: ['紙類'] }]);
    expect(src.search.map((r) => `${r.m}:${r.title}`)).toEqual(['inventory:衛生紙', 'ledger:午餐', 'plans:看牙醫']);
    expect(src.upcoming).toContainEqual({ m: 'plans', date: '2026-12-20', title: '看牙醫' });
  });
  it('帳目不含金額；未授權的家計簿不出現；查得到庫存', () => {
    const snap = buildAppFnSnapshot({ ...src, life: {} }, ['inventory', 'plans'], { enabled: true, today, at: call.at });
    expect(JSON.stringify(snap)).not.toMatch(/320|999|午餐/);
    expect(answerAppFn(snap, 'queryStock', { item: '衛生紙' }, call)).toMatchObject({ ok: true, text: '衛生紙：還有 4 包' });
    const withLedger = buildAppFnSnapshot({ ...src, life: {} }, ['ledger'], { enabled: true, today, at: call.at });
    expect(answerAppFn(withLedger, 'searchAll', { q: '午餐' }, call)).toMatchObject({ ok: true, items: ['帳目・午餐（2026/12/15）'] });
  });
  it('搜尋列與本機搜尋同範圍：共用固定支出、紀念日；個人固定支出與寵物不讀', () => {
    const e = device();
    const bill = { name: '電費', kind: 'Utility', category: 'utility', frequency: 'Monthly', months: [], dueDay: 15, windowStart: null, dueOffset: 0, amount: 1200, estimate: false, remindDays: [7, 1], paymentMethod: null, vehicleId: null, policyId: null, taxKey: null, startDate: today, active: true } satisfies BillFields;
    e.run(mutations.saveBill(null, bill, null));
    e.run(mutations.saveBill(null, { ...bill, name: '私房保費' }, 'me', () => 'sealed'));
    e.run(mutations.saveAnniversary(null, { name: '奶奶生日', kind: 'Birthday', month: 8, day: 15, lunar: true, remindDays: [] }, 2026));
    e.run({ label: '寵物', ops: [{ entity: 'pet', entityId: 'm', kind: 'create', fields: { name: '糰子' } }] } as Mutation);
    const rows = appFnSource(e.s, today, 'm').search;
    expect(rows).toEqual(expect.arrayContaining([{ m: 'ledger', kind: '固定支出', title: '電費', sub: '每期 15 日' }, { m: 'plans', kind: '紀念日', title: '奶奶生日', sub: '農曆 8/15' }]));
    expect(JSON.stringify(rows)).not.toMatch(/私房保費|糰子|1200/);
  });
});
