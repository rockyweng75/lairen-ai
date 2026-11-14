import { homeSummary, itemViews, batchViews, mutations, locationItemCounts, ItemRow } from '../src/data/inventory';
import { applySync, dropOptimistic, emptySync, SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

const createAndApply = (s: SyncState, m: ReturnType<typeof mutations.createConsumable>) => m.apply!(s);

describe('離線寫入（樂觀更新）', () => {
  it('新增耗材含初始庫存：本機立即算出庫存，送出後移除本機版本', () => {
    const m = mutations.createConsumable({
      name: '衛生紙', baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: 24, trackExpiry: true,
      defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '串', expiryDate: null, locationId: null },
    });
    const s = createAndApply(emptySync, m);
    const [item] = itemViews(s);
    expect(item).toMatchObject({ name: '衛生紙', stock: 12, low: true, pending: true });
    // 效期待補
    expect(homeSummary(s).expiryMissing).toHaveLength(1);
    const after = dropOptimistic(s, m.id);
    expect(itemViews(after)).toHaveLength(0);
  });

  it('用掉依 FEFO 在本機先扣；庫存不足回傳訊息', () => {
    const create = mutations.createConsumable({ name: '鮮奶', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '瓶', expiryDate: '2026-12-01', locationId: null } });
    let s = create.apply!(emptySync);
    const item = itemViews(s)[0] as ItemRow;
    const inM = mutations.transaction(s, item, { type: 'In', quantity: 3, unit: '瓶', expiryDate: '2026-11-20' });
    if (typeof inM === 'string') throw new Error(inM);
    s = inM.apply!(s);
    const use = mutations.transaction(s, item, { type: 'Use', quantity: 4, unit: '瓶' });
    if (typeof use === 'string') throw new Error(use);
    s = use.apply!(s);
    const batches = batchViews(s, item.id);
    expect(batches.map((b) => [b.expiryDate, b.remaining])).toEqual([['2026-12-01', 1]]);
    expect(mutations.transaction(s, item, { type: 'Use', quantity: 5, unit: '瓶' })).toBe('庫存不足，目前只有 1 瓶');
    expect(mutations.transaction(s, item, { type: 'Use', quantity: 1, unit: '箱' })).toBe('沒有「箱」這個單位');
  });

  it('伺服器版本到達時覆蓋本機修改（保留原 updatedAt）', () => {
    let s = applySync(emptySync, { cursor: 'c1', changes: { item: [{ id: 'i1', name: '舊名', trackingType: 'Consumable', baseUnit: '個', conversions: [], tags: [], updatedAt: '2026-11-13T01:00:00.000Z', isDeleted: false }] } });
    const m = mutations.updateItem(itemViews(s)[0], { name: '本機改名' });
    s = m.apply!(s);
    expect(itemViews(s)[0].name).toBe('本機改名');
    s = applySync(s, { cursor: 'c2', changes: { item: [{ id: 'i1', name: '伺服器名', trackingType: 'Consumable', baseUnit: '個', conversions: [], tags: [], updatedAt: '2026-11-13T02:00:00.000Z', isDeleted: false }] } });
    expect(itemViews(s)[0].name).toBe('伺服器名');
  });

  it('刪除位置時物品跟著搬移', () => {
    let s = mutations.createLocation({ name: '客廳', parentId: null }, 0).apply!(emptySync);
    s = mutations.createLocation({ name: '廚房', parentId: null }, 1).apply!(s);
    const [living, kitchen] = Object.values(s.entities.location);
    s = mutations.createConsumable({ name: '電池', baseUnit: '顆', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: living.id, tags: [], initial: { quantity: 4, unit: '顆', expiryDate: null, locationId: living.id } }).apply!(s);
    expect(locationItemCounts(s).get(living.id)).toBe(1);
    s = mutations.deleteLocation(living.id, kitchen.id).apply!(s);
    expect(locationItemCounts(s).get(kitchen.id)).toBe(1);
  });
});
