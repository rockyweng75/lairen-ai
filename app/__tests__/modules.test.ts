import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { mutations, type Mutation } from '../src/data/mutations';
import { areaAllowed, areaOf, enabledModuleKeys, moduleSummaries, sectionsFor, startRoute } from '../src/data/modules';
import { dueTrips, nextTrip, todoViews, tripShoppingList } from '../src/modules/plans/data';
import { shoppingViews } from '../src/modules/ledger/data';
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
      (mu as Mutation).ops.forEach((d, i) => applyOp(m, { ...d, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const household = (modules: Array<'inventory' | 'ledger' | 'plans' | 'vehicle'>) => {
  const d = device();
  d.run(mutations.createHousehold({ name: '家', memberId: 'm', displayName: '爸爸', modules, spaces: [], items: [], devices: {} }));
  return d;
};
const today = '2026-11-17'; // 週二

describe('模組切換與停用居家倉管', () => {
  it('居家倉管可以停用，但至少保留一個模組', () => {
    const d = household(['inventory', 'ledger']);
    d.run(mutations.toggleModule(d.s, 'inventory', false));
    expect(enabledModuleKeys(d.s)).toEqual(['ledger']);
    expect(mutations.toggleModule(d.s, 'ledger', false)).toBe('至少要保留一個模組');
    d.run(mutations.toggleModule(d.s, 'inventory', true));
    expect(enabledModuleKeys(d.s)).toEqual(['inventory', 'ledger']);
  });

  it('首次設定只選家計簿與家庭計劃：不開居家倉管；都沒選時開居家倉管', () => {
    expect(enabledModuleKeys(household(['ledger', 'plans']).s)).toEqual(['ledger', 'plans']);
    expect(enabledModuleKeys(household([]).s)).toEqual(['inventory']);
  });

  it('起始路由（#63）：跨模組的「今天」；沒有可用模組時到家庭與設定', () => {
    const d = household(['inventory', 'ledger', 'plans']);
    expect(startRoute(d.s)).toBe('/home');
    d.run(mutations.toggleModule(d.s, 'inventory', false));
    expect(startRoute(d.s)).toBe('/home');
    expect(startRoute({ entities: {} } as never)).toBe('/household');
  });

  it('停用居家倉管後，倉管的畫面（物品、採購、位置、掃描）不能進；今天與共用畫面可以', () => {
    const d = household(['inventory', 'plans']);
    expect(areaAllowed(d.s, 'items')).toBe(true);
    d.run(mutations.toggleModule(d.s, 'inventory', false));
    for (const a of ['items', 'shopping', 'locations', 'scan', 'item', 'purchase']) expect(areaAllowed(d.s, a)).toBe(false);
    for (const a of ['home', 'plans', 'household', 'notifications', 'assistant']) expect(areaAllowed(d.s, a)).toBe(true);
    expect(areaAllowed(d.s, 'ledger')).toBe(false);
  });

  it('路由區域略過群組（#63）：(tabs) 內的今天、物品與各模組', () => {
    expect(areaOf(['(tabs)', 'home'])).toBe('home');
    expect(areaOf(['(tabs)', 'ledger', 'bills'])).toBe('ledger');
    expect(areaOf(['item', '[id]'])).toBe('item');
    expect(areaOf([])).toBeUndefined();
  });

  it('模組子頁改為頁首分段切換（#63）', () => {
    expect(sectionsFor('/ledger')).toMatchObject({ module: 'ledger', value: 'index' });
    expect(sectionsFor('/ledger/bills')?.value).toBe('bills');
    expect(sectionsFor('/plans/todos')?.options.map((o) => o.label)).toEqual(['月曆', '待辦', '吃飯', '目標']);
    expect(sectionsFor('/life/transit')?.value).toBe('');
    expect(sectionsFor('/life/oil')?.value).toBe('');
    expect(sectionsFor('/life/xyz')).toBeNull();
    expect(sectionsFor('/home')).toBeNull();
  });

  it('模組選單的今日摘要', () => {
    const d = household(['inventory', 'plans']);
    d.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
    d.run(mutations.savePlan(null, { kind: 'Todo', title: '繳電費', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [] }));
    const s = moduleSummaries(d.s, today);
    expect(s.inventory).toBe('待買 1');
    expect(s.plans).toBe('今天 1 件');
    expect(s.ledger).toBeUndefined();
  });
});

describe('預約採購', () => {
  const trip = { date: '2026-11-21', remind: 'Evening' as const, assignee: 'm', scope: 'all' as const, weekly: false, today };

  it('建立：家庭計劃出現待辦，來源是採購清單；不能選過去的日期', () => {
    const d = household(['inventory', 'plans']);
    const { ids } = d.run(mutations.scheduleShopping(trip));
    const todo = todoViews(d.s, null, today).find((v) => v.event.id === ids!.id)!;
    expect(todo.event).toMatchObject({ title: '週六採購', startDate: '2026-11-21', assignees: ['m'], remind: 'Evening', source: { module: 'inventory', kind: 'shopping' } });
    expect(nextTrip(d.s)?.due).toBe('2026-11-21');
    expect(mutations.scheduleShopping({ ...trip, date: '2026-11-16' })).toBe('日期不能早於今天');
    expect(mutations.scheduleShopping({ ...trip, date: null })).toBe('請選擇日期');
  });

  it('待辦內容即時顯示清單；只選快用完時只列自動加入的', () => {
    const d = household(['inventory', 'plans']);
    d.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
    const { ids } = d.run(mutations.scheduleShopping({ ...trip, scope: 'low' }));
    const ev = todoViews(d.s, null, today).find((v) => v.event.id === ids!.id)!.event;
    expect(tripShoppingList(d.s, ev, today)).toHaveLength(0);
    expect(tripShoppingList(d.s, { shoppingScope: 'all' }, today).map((r) => r.name)).toEqual(['雞蛋']);
    d.run(mutations.addShopping({ itemId: null, name: '牛奶', quantity: 1, unit: '瓶' }));
    expect(tripShoppingList(d.s, { shoppingScope: 'all' }, today)).toHaveLength(2);
  });

  it('完成採購時待辦一起打勾；撤銷採購時取消打勾、復原時再打勾', () => {
    const d = household(['inventory', 'plans']);
    const shop = d.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
    const { ids } = d.run(mutations.scheduleShopping({ ...trip, date: today }));
    expect(dueTrips(d.s, today).map((t) => t.event.id)).toEqual([ids!.id]);
    const p = d.run(mutations.purchase(d.s, {
      date: today, store: '', paymentMethod: 'Cash', ownerUserId: null, total: null, source: 'Shopping', memberId: 'm',
      lines: [{ itemId: null, freeText: '雞蛋', quantity: 1, unit: '盒', shoppingListItemId: shop.ids!.id }],
      tripCompletions: dueTrips(d.s, today).map((t) => ({ eventId: t.event.id, occurrence: t.due })),
    }));
    expect(shoppingViews(d.s, () => '')).toHaveLength(0);
    expect(todoViews(d.s, null, today).find((v) => v.event.id === ids!.id)!.group).toBe('done');
    expect(nextTrip(d.s)).toBeNull();
    d.run(mutations.undoPurchase(d.s, p.operationId));
    expect(todoViews(d.s, null, today).find((v) => v.event.id === ids!.id)!.group).toBe('today');
    d.run(mutations.restorePurchase(d.s, p.operationId));
    expect(todoViews(d.s, null, today).find((v) => v.event.id === ids!.id)!.group).toBe('done');
  });

  it('每週重複：完成這一次後排下一次', () => {
    const d = household(['inventory', 'plans']);
    const { ids } = d.run(mutations.scheduleShopping({ ...trip, weekly: true }));
    expect(nextTrip(d.s)?.event.title).toBe('每週六採購');
    d.run(mutations.purchase(d.s, {
      date: '2026-11-21', store: '', paymentMethod: 'Cash', ownerUserId: null, total: null, source: 'Shopping',
      lines: [{ itemId: null, freeText: '雞蛋', quantity: 1, unit: '盒' }],
      tripCompletions: [{ eventId: ids!.id, occurrence: '2026-11-21' }],
    }));
    expect(nextTrip(d.s)?.due).toBe('2026-11-28');
  });
});

describe('其他模組關聯', () => {
  it('轉成待辦記下來源；同一來源未完成時不重複建立', () => {
    const d = household(['inventory', 'plans']);
    const source = { module: 'inventory' as const, kind: 'schedule' as const, id: 'sch-1', label: '冷氣・清濾網' };
    d.run(mutations.linkTodo(d.s, { title: '冷氣清濾網', date: today, source, assignee: null, remind: 'None' }));
    expect(todoViews(d.s, null, today)[0].event.source).toEqual(source);
    expect(mutations.linkTodo(d.s, { title: '冷氣清濾網', date: today, source, assignee: null, remind: 'None' })).toMatch('已在待辦裡');
  });

  it('行程要準備的東西加進採購清單（已在清單上的略過），可復原', () => {
    const d = household(['inventory', 'plans']);
    const ev = d.run(mutations.savePlan(null, { kind: 'Event', title: '烤肉', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: [], prep: ['木炭', '烤肉醬'] }));
    d.run(mutations.addShopping({ itemId: null, name: '木炭', quantity: 1, unit: '包' }));
    const event = { id: ev.ids!.id, kind: 'Event' as const, title: '烤肉', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None' as const, remind: 'None' as const, assignees: [], prep: ['木炭', '烤肉醬'] };
    const m = d.run(mutations.prepToShopping(d.s, event));
    expect(shoppingViews(d.s, () => '').map((r) => r.name).sort()).toEqual(['木炭', '烤肉醬']);
    expect(mutations.prepToShopping(d.s, event)).toMatch('都已在採購清單上');
    d.run(m.undo);
    expect(shoppingViews(d.s, () => '').map((r) => r.name)).toEqual(['木炭']);
  });
});
