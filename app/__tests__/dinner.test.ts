import { applyOp, BUILTIN_DISHES, checkIngredients, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { allDishes, expiringNames, myDishes, stockItems } from '../src/modules/plans/dishes';
import { itemViews } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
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
const TODAY = '2026-12-10';

function kitchen() {
  const d = device();
  d.run(mutations.createConsumable({ name: '雞蛋', baseUnit: '顆', conversions: [{ unitName: '盒', factorToBase: 10 }], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 10, unit: '顆', expiryDate: '2026-12-14', locationId: null } }));
  d.run(mutations.createConsumable({ name: '番茄', baseUnit: '顆', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '顆', expiryDate: '2026-12-30', locationId: null } }));
  const id = (name: string) => itemViews(d.s).find((i) => i.name === name)!;
  return { d, id };
}

describe('晚餐轉盤（#65-B）', () => {
  it('庫存與快到期：7 天內到期的列入加權名單', () => {
    const { d } = kitchen();
    const items = stockItems(d.s);
    expect(items.find((i) => i.name === '雞蛋')).toMatchObject({ stock: 10, nearestExpiry: '2026-12-14' });
    expect(expiringNames(items, TODAY)).toEqual(['雞蛋']);
  });

  it('番茄炒蛋 6 人份：缺的加採購（已在清單略過）、可復原', () => {
    const { d } = kitchen();
    const dish = BUILTIN_DISHES.find((x) => x.name === '番茄炒蛋')!;
    const checks = checkIngredients(dish, stockItems(d.s), 6);
    const missing = checks.filter((c) => c.status === 'none' || c.status === 'short');
    expect(missing.map((c) => c.ingredient.name)).toEqual(['番茄', '蔥']);
    const lines = missing.map((c) => ({ itemId: c.item?.id ?? null, name: c.item?.name ?? c.ingredient.name, quantity: c.missing, unit: c.ingredient.unit }));
    const m = d.run(mutations.dinnerShopping(d.s, dish.name, lines));
    expect(liveRows<{ name: string }>(d.s, 'shopping').map((r) => r.name).sort()).toEqual(['番茄', '蔥']);
    expect(mutations.dinnerShopping(d.s, dish.name, lines)).toBe('缺的材料都已在採購清單上');
    d.run(m.undo);
    expect(liveRows(d.s, 'shopping')).toHaveLength(0);
  });

  it('煮好了用掉材料：多樣一起扣（同一物品合併、單位換算），一次復原；不足時不寫入', () => {
    const { d, id } = kitchen();
    expect(mutations.cookDish(d.s, '番茄炒蛋', [{ itemId: id('番茄').id, quantity: 2, unit: '顆' }])).toContain('庫存不足');
    const m = d.run(mutations.cookDish(d.s, '番茄炒蛋', [
      { itemId: id('雞蛋').id, quantity: 4, unit: '顆' },
      { itemId: id('雞蛋').id, quantity: 0.2, unit: '盒' },
      { itemId: id('番茄').id, quantity: 1, unit: '顆' },
      { itemId: id('番茄').id, quantity: 0, unit: '顆' },
    ]));
    expect(id('雞蛋').stock).toBe(4);
    expect(id('番茄').stock).toBe(0);
    d.run(mutations.undoTransaction(d.s, m.txId));
    expect(id('雞蛋').stock).toBe(10);
    expect(id('番茄').stock).toBe(1);
    expect(mutations.cookDish(d.s, 'x', [{ itemId: id('雞蛋').id, quantity: 1, unit: '箱' }])).toContain('箱');
  });

  it('我的菜色：從內建複製後內建那道不重複列；驗證；刪除可復原', () => {
    const { d } = kitchen();
    const base = BUILTIN_DISHES.find((x) => x.name === '番茄炒蛋')!;
    expect(mutations.saveDish(null, { ...base, name: ' ', from: base.id })).toContain('菜名');
    const m = d.run(mutations.saveDish(null, { name: '番茄炒蛋（少糖）', cat: base.cat, serves: 4, tags: base.tags, ingredients: base.ingredients.filter((i) => i.name !== '糖'), from: base.id }));
    const all = allDishes(d.s);
    expect(all.mine.map((x) => x.name)).toEqual(['番茄炒蛋（少糖）']);
    expect(all.builtin.some((x) => x.id === base.id)).toBe(false);
    // 修改保留 id；復原回到修改前
    const mine = myDishes(d.s)[0];
    const u = d.run(mutations.saveDish(mine, { ...mine, serves: 2 }));
    expect(myDishes(d.s)[0].serves).toBe(2);
    d.run(u.undo);
    expect(myDishes(d.s)[0].serves).toBe(4);
    d.run(mutations.deleteDish(m.dishId));
    expect(myDishes(d.s)).toHaveLength(0);
    d.run(mutations.restoreDish(m.dishId));
    expect(myDishes(d.s)).toHaveLength(1);
  });
});

describe('計時器連到設備（#65 §6）', () => {
  it('洗衣結束記一筆使用一次，可復原；非使用中的設備不能記', () => {
    const d = device();
    const a = d.run(mutations.createAsset({ name: '洗衣機', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    const asset = itemViews(d.s).find((i) => i.asset?.id === a.assetId)!.asset!;
    const m = d.run(mutations.assetUse(asset, TODAY, '洗衣 50 分鐘'));
    const events = () => liveRows<{ type: string }>(d.s, 'assetEvent');
    expect(events().map((e) => e.type)).toEqual(['Use']);
    d.run(m.undo);
    expect(events()).toHaveLength(0);
    expect(mutations.assetUse({ ...asset, status: 'Repairing' }, TODAY, 'x')).toContain('使用中');
  });
});
