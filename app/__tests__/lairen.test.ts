import { applyOp, emptyMaterialized, HlcClock, quickCommandsFor, type Op } from '@home/shared';
import { contextFromPath, EMPTY_RECENT, itemSuggestions, pushRecent, RECENT_MAX, routeInput, searchAll, togglePin, visibleRecent } from '../src/data/lairen';
import type { LockKey } from '../src/data/moduleLock';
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
const today = '2026-11-28';
const all = () => true;
const none = new Set<LockKey>();

function home() {
  const d = device();
  const itemId = d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: 2, trackExpiry: false, defaultLocationId: null, tags: ['紙類'], initial: { quantity: 4, unit: '包', expiryDate: null, locationId: null } })).ids!.itemId;
  d.run(mutations.addEntry({ type: 'Expense', amount: 320, date: today, category: 'dining', paymentMethod: 'Cash', note: '衛生紙團購', source: 'Manual', sourceRefId: null }, null));
  d.run(mutations.addEntry({ type: 'Expense', amount: 999, date: today, category: 'dining', paymentMethod: 'Cash', note: '衛生紙私房', source: 'Manual', sourceRefId: null }, 'me', () => 'sealed'));
  d.run(mutations.savePlan(null, { kind: 'Event', title: '買衛生紙', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }) as Mutation);
  return { d, itemId: itemId as string };
}

describe('＃107 本機搜尋', () => {
  it('物品、帳目、行程都搜得到（含標籤），個人帳不出現', () => {
    const { d } = home();
    const hits = searchAll(d.s, '衛生紙', { hidden: none, enabled: all });
    expect(hits.map((h) => h.kind)).toEqual(['item', 'entry', 'plan']);
    expect(hits[0]).toMatchObject({ title: '衛生紙', sub: '還有 4 包', href: expect.stringMatching(/^\/item\//) });
    expect(hits.some((h) => h.title.includes('私房'))).toBe(false);
    expect(searchAll(d.s, '#紙類', { hidden: none, enabled: all })).toHaveLength(1);
    expect(searchAll(d.s, '  ', { hidden: none, enabled: all })).toEqual([]);
  });
  it('上鎖或停用的模組不出現在搜尋結果', () => {
    const { d } = home();
    expect(searchAll(d.s, '衛生紙', { hidden: new Set<LockKey>(['ledger']), enabled: all }).map((h) => h.kind)).toEqual(['item', 'plan']);
    expect(searchAll(d.s, '衛生紙', { hidden: none, enabled: (m) => m !== 'plans' }).map((h) => h.kind)).toEqual(['item', 'entry']);
  });
});

describe('＃107 輸入分流', () => {
  it('空白：快速指令與最近；指令：問來人優先；有搜尋結果：搜尋優先；其他：問來人', () => {
    expect(routeInput('', 0, today)).toEqual(['quick', 'recent']);
    expect(routeInput('午餐 120', 0, today)[0]).toBe('ask');
    expect(routeInput('加油 1200 里程 35210', 3, today)[0]).toBe('ask');
    expect(routeInput('衛生紙', 2, today)).toEqual(['search', 'ask', 'quick']);
    expect(routeInput('講個笑話', 0, today)).toEqual(['ask', 'quick']);
  });
});

describe('＃107 情境建議', () => {
  it('依畫面推測情境與快速指令排序', () => {
    expect(contextFromPath('/ledger/budget')).toMatchObject({ ctx: 'ledger', label: '家計簿' });
    expect(contextFromPath('/vehicle')?.ctx).toBe('vehicle');
    expect(contextFromPath('/items')?.ctx).toBe('inventory');
    expect(contextFromPath('/home')).toBeNull();
    expect(contextFromPath('/item/abc')).toMatchObject({ ctx: 'item', itemId: 'abc' });
    expect(contextFromPath('/household')).toBeNull();
    expect(quickCommandsFor('ledger', all)[0].key).toBe('entry');
    expect(quickCommandsFor('vehicle', all)[0].key).toBe('fuel');
  });
  it('物品頁建議問這個物品；上鎖模組的快速指令不列', () => {
    const { d, itemId } = home();
    expect(itemSuggestions(d.s, itemId)).toEqual(['衛生紙還剩多少', '衛生紙用完了', '買了衛生紙']);
    expect(quickCommandsFor('ledger', (m) => m !== 'ledger').some((c) => c.module === 'ledger')).toBe(false);
  });
});

describe('＃107 最近與釘選', () => {
  it('最近：新的在前、不重複、最多 8 筆；釘選在前', () => {
    let st = EMPTY_RECENT;
    for (let i = 0; i < 10; i++) st = pushRecent(st, `指令${i}`);
    st = pushRecent(st, '指令5');
    expect(st.recent).toHaveLength(RECENT_MAX);
    expect(st.recent[0]).toBe('指令5');
    expect(st.recent.filter((x) => x === '指令5')).toHaveLength(1);
    st = togglePin(st, '指令3');
    expect(visibleRecent(st, none, today)[0]).toEqual({ text: '指令3', pinned: true });
    expect(togglePin(st, '指令3').pinned).toEqual([]);
  });
  it('用到上鎖模組的最近指令不列', () => {
    const st = pushRecent(pushRecent(EMPTY_RECENT, '午餐 120'), '計時 10 分鐘');
    expect(visibleRecent(st, new Set<LockKey>(['ledger']), today).map((r) => r.text)).toEqual(['計時 10 分鐘']);
  });
});
