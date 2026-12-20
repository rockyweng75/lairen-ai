import { addDays, applyOp, buildTodayPending, emptyMaterialized, HlcClock, maskTodayPending, todayTaipei, type ModuleKey, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { collectTodayPending, ledgerCardOf, plansCardOf } from '../src/data/todayPage';
import type { EntryFields } from '../src/modules/ledger/data';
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
const today = todayTaipei();
// 測試用「加密」：個人帳只有本人解得開（entryViews 只對 ownerUserId===me 呼叫 open）
const seal = (f: EntryFields) => JSON.stringify(f);
const open = (sealed: string) => JSON.parse(sealed) as EntryFields;
const entry = (amount: number | null, note = ''): EntryFields => ({ type: 'Expense', amount, date: today, category: 'food', paymentMethod: 'Cash', note, source: 'Manual', sourceRefId: null });
const all = (_m: ModuleKey) => true;

function home() {
  const d = device();
  d.run(mutations.createConsumable({ name: '牛奶', baseUnit: '瓶', conversions: [], safetyStock: 2, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '瓶', expiryDate: null, locationId: null } }));
  d.run(mutations.createConsumable({ name: '優格', baseUnit: '杯', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '杯', expiryDate: addDays(today, 2), locationId: null } }));
  d.run(mutations.createConsumable({ name: '白米', baseUnit: '包', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '包', expiryDate: null, locationId: null } }));
  d.run(mutations.createConsumable({ name: '雞蛋', baseUnit: '顆', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 10, unit: '顆', expiryDate: null, locationId: null } }));
  d.run(mutations.savePlan(null, { kind: 'Todo', title: '倒垃圾', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }));
  d.run(mutations.savePlan(null, { kind: 'Todo', title: '繳電費', startDate: addDays(today, -1), endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }));
  d.run(mutations.savePlan(null, { kind: 'Todo', title: '下週的事', startDate: addDays(today, 7), endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }));
  d.run(mutations.addEntry(entry(null, '全聯'), null));
  return d;
}

describe('今天頁待處理（#63）', () => {
  it('跨模組收集並依急迫排序：逾期待辦在前、效期待補合併「一次補」、只列今天以前的待辦', () => {
    const d = home();
    const list = buildTodayPending(collectTodayPending(d.s, { today, me: 'dad', open, on: all }), { today });
    const titles = list.map((p) => p.title);
    expect(titles[0]).toBe('繳電費');
    expect(titles).toEqual(expect.arrayContaining(['倒垃圾', '牛奶庫存不足', `優格 2 天後到期`, '2 件效期待補', '全聯金額待補']));
    expect(titles).not.toContain('下週的事');
    expect(list.find((p) => p.kind === 'expiryMissing')).toMatchObject({ action: '一次補', detail: '白米、雞蛋' });
    expect(list.findIndex((p) => p.title === '牛奶庫存不足')).toBeLessThan(list.findIndex((p) => p.kind === 'expiryMissing'));
  });

  it('模組未開啟的項目不收；已顯示成建議卡的來源不重複', () => {
    const d = home();
    const raw = collectTodayPending(d.s, { today, me: 'dad', open, on: (m) => m === 'inventory' });
    expect(raw.some((p) => p.module === 'plans' || p.module === 'ledger')).toBe(false);
    const milk = raw.find((p) => p.title === '牛奶庫存不足')!;
    expect(buildTodayPending(raw, { today, suggested: [milk.source] }).some((p) => p.title === '牛奶庫存不足')).toBe(false);
  });

  it('上鎖的家計簿只算筆數，不列帳目內容', () => {
    const d = home();
    const list = buildTodayPending(collectTodayPending(d.s, { today, me: 'dad', open, on: all }), { today });
    const m = maskTodayPending(list, new Set(['ledger']));
    expect(m.shown.some((p) => p.module === 'ledger')).toBe(false);
    expect(m.locked).toEqual([{ module: 'ledger', count: 1 }]);
  });
});

describe('今天頁摘要卡（#63）', () => {
  it('家計簿：共用＋自己的個人帳，不含別人的個人帳', () => {
    const d = device();
    d.run(mutations.addEntry(entry(1000), null));
    d.run(mutations.addEntry(entry(300), 'dad', seal));
    d.run(mutations.addEntry(entry(5000), 'mom', seal));
    expect(ledgerCardOf(d.s, 'dad', open, today).expense).toBe(1300);
    expect(ledgerCardOf(d.s, 'mom', open, today).expense).toBe(6000);
    expect(ledgerCardOf(d.s, null, open, today).expense).toBe(1000);
  });

  it('家庭計劃：今天（含逾期）待辦數與前兩項', () => {
    const d = home();
    expect(plansCardOf(d.s, 'dad', today)).toEqual({ count: 2, titles: ['繳電費', '倒垃圾'] });
  });
});
