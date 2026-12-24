import { dueViews } from '../src/data/history';
import { applyOp, emptyMaterialized, HlcClock, itemIconOf, type Materialized } from '@home/shared';
import { batchViews, homeSummary, itemViews, ItemRow, locationItemCounts, locationNodes } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

/** 模擬一台裝置：把 Mutation 轉成 Op 並套用 */
function device(name: string, m: Materialized = emptyMaterialized()) {
  let seq = 0;
  let t = 1_700_000_000_000;
  const clock = new HlcClock(name, undefined, () => (t += 10));
  const ops: ReturnType<typeof toOps> = [];
  function toOps(mu: Mutation) {
    return mu.ops.map((d, i) => ({ ...d, id: `${name}-${seq + 1}-${i}`, device: name, seq: ++seq, hlc: clock.tick(), author: `member-${name}` }));
  }
  return {
    m,
    get s(): SyncState {
      return { entities: m.entities };
    },
    run(mu: Mutation | string) {
      if (typeof mu === 'string') throw new Error(mu);
      const o = toOps(mu);
      o.forEach((x) => applyOp(m, x));
      ops.push(...o);
      return mu;
    },
    receive(others: typeof ops) {
      others.forEach((x) => {
        applyOp(m, x);
        clock.receive(x.hlc);
      });
    },
    ops,
  };
}

describe('本機寫入', () => {
  it('建立家庭：成員、模組、空間與範本物品', () => {
    const a = device('A');
    a.run(mutations.createHousehold({ name: '甜蜜的家', memberId: 'member-A', displayName: '爸爸', modules: ['inventory', 'ledger'], spaces: ['廚房', '儲藏室'], items: ['tissue', 'rice'], devices: { 'dev-A': 'pub' } }));
    expect(Object.values(a.s.entities.household)[0]).toMatchObject({ name: '甜蜜的家' });
    expect(a.s.entities.member['member-A']).toMatchObject({ role: 'Admin', displayName: '爸爸' });
    expect(Object.values(a.s.entities.module).filter((x) => x.isEnabled).map((x) => x.key).sort()).toEqual(['inventory', 'ledger']);
    const items = itemViews(a.s);
    expect(items.map((i) => i.name).sort()).toEqual(['白米', '衛生紙']);
    expect(items.find((i) => i.name === '白米')).toMatchObject({ trackExpiry: true, stock: 0 });
  });

  it('新增耗材含初始庫存、效期待補；FEFO 用掉；庫存不足與單位錯誤', () => {
    const a = device('A');
    a.run(mutations.createConsumable({ name: '鮮奶', baseUnit: '瓶', conversions: [{ unitName: '箱', factorToBase: 6 }], safetyStock: 4, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '箱', expiryDate: null, locationId: null } }));
    const item = itemViews(a.s)[0] as ItemRow;
    expect(itemViews(a.s)[0]).toMatchObject({ stock: 6 });
    expect(homeSummary(a.s).expiryMissing).toHaveLength(1);
    a.run(mutations.transaction(a.s, item, { type: 'In', quantity: 2, unit: '瓶', expiryDate: '2026-11-20' }));
    a.run(mutations.transaction(a.s, item, { type: 'Use', quantity: 3, unit: '瓶' }));
    expect(batchViews(a.s, item.id).map((b) => [b.expiryDate, b.remaining])).toEqual([[null, 5]]);
    expect(mutations.transaction(a.s, item, { type: 'Use', quantity: 1, unit: '盒' })).toBe('沒有「盒」這個單位');
    expect(mutations.transaction(a.s, item, { type: 'Use', quantity: 2, unit: '箱' })).toBe('庫存不足，目前只有 5 瓶');
  });

  it('復原異動：同一操作的所有紀錄一起撤銷', () => {
    const a = device('A');
    a.run(mutations.createConsumable({ name: '電池', baseUnit: '顆', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '顆', expiryDate: null, locationId: null } }));
    const item = itemViews(a.s)[0] as ItemRow;
    a.run(mutations.transaction(a.s, item, { type: 'In', quantity: 2, unit: '顆' }));
    const use = a.run(mutations.transaction(a.s, item, { type: 'Use', quantity: 3, unit: '顆' })) as Mutation & { txId: string };
    expect(itemViews(a.s)[0].stock).toBe(1);
    a.run(mutations.undoTransaction(a.s, use.txId));
    expect(itemViews(a.s)[0].stock).toBe(4);
  });

  it('刪除位置時物品跟著搬移', () => {
    const a = device('A');
    const living = a.run(mutations.createLocation({ name: '客廳', parentId: null }, 0)).ids!.id;
    const kitchen = a.run(mutations.createLocation({ name: '廚房', parentId: null }, 1)).ids!.id;
    a.run(mutations.createConsumable({ name: '電池', baseUnit: '顆', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: living, tags: [], initial: { quantity: 4, unit: '顆', expiryDate: null, locationId: living } }));
    a.run(mutations.deleteLocation(a.s, living, kitchen));
    expect(locationItemCounts(a.s).get(kitchen)).toBe(1);
    expect(locationNodes(a.s).map((n) => n.name)).toEqual(['廚房']);
  });
});

describe('品項圖示', () => {
  it('預設依名稱自動配對；自己挑的會保存，改名後仍保留；改回自動後跟著名稱', () => {
    const a = device('A');
    a.run(mutations.createConsumable({ name: '洗衣精', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] }));
    let item = itemViews(a.s)[0] as ItemRow;
    expect(item.icon).toBeNull();
    expect(itemIconOf(item)).toBe('washing-machine');
    a.run(mutations.updateItem(item, { icon: 'spray-can' }));
    a.run(mutations.updateItem(itemViews(a.s)[0] as ItemRow, { name: '洗碗精' }));
    item = itemViews(a.s)[0] as ItemRow;
    expect(itemIconOf(item)).toBe('spray-can');
    a.run(mutations.updateItem(item, { icon: null }));
    expect(itemIconOf(itemViews(a.s)[0])).toBe('soap-dispenser-droplet');
    const m = mutations.createAsset({ name: '除濕機', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null });
    a.run(m);
    expect(itemIconOf(itemViews(a.s).find((i) => i.name === '除濕機')!)).toBe('droplets');
  });

  it('刪除物品是軟刪除：清單與保養到期一起消失，復原後回來', () => {
    const a = device('A');
    const ac = mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null });
    a.run(ac);
    a.run(mutations.addSchedule(ac.assetId, { title: '清濾網', intervalDays: 30, startFrom: '2020-01-01' }));
    const item = itemViews(a.s)[0] as ItemRow;
    expect(dueViews(a.s, '2026-11-16').some((x) => x.kind === 'maintenance')).toBe(true);
    a.run(mutations.deleteItem(item));
    expect(itemViews(a.s)).toHaveLength(0);
    expect(dueViews(a.s, '2026-11-16')).toEqual([]);
    a.run(mutations.restoreItem(item));
    expect(itemViews(a.s).map((i) => i.name)).toEqual(['冷氣']);
    expect(dueViews(a.s, '2026-11-16').some((x) => x.kind === 'maintenance')).toBe(true);
  });

  it('類型建立後不可更改：updateItem 帶 trackingType 也不寫入', () => {
    const a = device('A');
    a.run(mutations.createConsumable({ name: '洗衣精', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] }));
    const item = itemViews(a.s)[0] as ItemRow;
    const m = mutations.updateItem(item, { name: '洗衣精補充包', trackingType: 'Asset' } as never);
    expect(m.ops[0].fields).toEqual({ name: '洗衣精補充包' });
    a.run(m);
    expect(itemViews(a.s)[0]).toMatchObject({ name: '洗衣精補充包', trackingType: 'Consumable' });
  });
});

describe('兩台裝置合併', () => {
  it('同時用掉造成負庫存 → 首頁提示庫存差異，補回後一致', () => {
    const a = device('A');
    a.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 3, unit: '包', expiryDate: null, locationId: null } }));
    const b = device('B');
    b.receive(a.ops);
    const itemA = itemViews(a.s)[0] as ItemRow;
    const itemB = itemViews(b.s)[0] as ItemRow;
    a.run(mutations.transaction(a.s, itemA, { type: 'Use', quantity: 2, unit: '包' }));
    b.run(mutations.transaction(b.s, itemB, { type: 'Use', quantity: 2, unit: '包' }));
    const aNew = a.ops.slice(-1);
    a.receive(b.ops.slice(-1));
    b.receive(aNew);
    expect(itemViews(a.s)[0].stock).toBe(-1);
    expect(itemViews(b.s)[0].stock).toBe(-1);
    const issue = homeSummary(a.s).stockIssues[0];
    expect(issue.shortage).toBe(1);
    a.run(mutations.fixShortage(issue.batchId, issue.item, issue.shortage));
    b.receive(a.ops.slice(-1));
    expect(itemViews(b.s)[0].stock).toBe(0);
    expect(homeSummary(b.s).stockIssues).toHaveLength(0);
  });

  it('同時改同一物品不同欄位：兩邊都保留；同時搬移造成循環 → 放回最上層並標記', () => {
    const a = device('A');
    const x = a.run(mutations.createLocation({ name: '客廳', parentId: null }, 0)).ids!.id;
    const y = a.run(mutations.createLocation({ name: '櫃子', parentId: null }, 1)).ids!.id;
    a.run(mutations.createConsumable({ name: '洗衣精', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: undefined }));
    const b = device('B');
    b.receive(a.ops);
    const item = itemViews(a.s)[0] as ItemRow;
    const n = a.ops.length;
    a.run(mutations.updateItem(item, { name: '洗衣精（大）' }));
    b.run(mutations.updateItem(item, { safetyStock: 2 }));
    a.run(mutations.updateLocation(x, { parentId: y }));
    b.run(mutations.updateLocation(y, { parentId: x }));
    const fromA = a.ops.slice(n);
    a.receive(b.ops.slice(-2));
    b.receive(fromA);
    for (const d of [a, b]) {
      expect(itemViews(d.s)[0]).toMatchObject({ name: '洗衣精（大）', safetyStock: 2 });
      const nodes = locationNodes(d.s);
      expect(nodes.filter((l) => l.conflict).length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(locationNodes(a.s))).toBe(JSON.stringify(locationNodes(b.s)));
  });
});
