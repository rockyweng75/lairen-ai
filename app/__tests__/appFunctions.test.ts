import { answerAppFn, applyOp, buildAppFnSnapshot, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { appFnSource } from '../src/data/appFunctions';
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
});
