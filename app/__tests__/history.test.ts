import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { activityViews, boughtViews, depositsOf, disposalStats, disposalViews, dueViews, groupByDate, handledNotices, barcodesOf } from '../src/data/history';
import { itemViews } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

const NOW = Date.parse('2026-11-16T10:00:00Z');
function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = NOW - 3600_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T, author = 'mom'): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author } as Op));
      return mu as Exclude<T, string>;
    },
    item(name: string) { return itemViews(this.s).find((i) => i.name === name)!; },
  };
}
const names: Record<string, string> = { mom: '媽媽', dad: '爸爸' };
const name = (id: string | null) => (id ? names[id] ?? null : null);
const today = '2026-11-16';
const consumable = (name: string, trackExpiry = false, quantity = 0) => mutations.createConsumable({ name, baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: null, trackExpiry, defaultLocationId: null, tags: [], initial: quantity ? { quantity, unit: '包', expiryDate: null, locationId: null } : null } as never);

describe('全家異動紀錄', () => {
  it('列出入庫、用掉、丟棄；自己 24 小時內可撤銷，家人的與採購入庫不行', () => {
    const d = device();
    d.run(consumable('衛生紙'));
    d.run(mutations.purchase(d.s, { date: today, store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 219, lines: [{ itemId: d.item('衛生紙').id, quantity: 1, unit: '串', amount: 219 }] }));
    d.run(mutations.transaction(d.s, d.item('衛生紙'), { type: 'Use', quantity: 1, unit: '包' }), 'dad');
    d.run(mutations.transaction(d.s, d.item('衛生紙'), { type: 'Discard', quantity: 2, unit: '包', reason: '受潮' }));
    const list = activityViews(d.s, { me: 'mom', nowIso: new Date(NOW).toISOString(), name });
    expect(list.map((a) => [a.type, a.qtyText, a.byName, a.undoable])).toEqual([
      ['Discard', '−2 包', '媽媽', true],
      ['Use', '−1 包', '爸爸', false],
      ['In', '+1 串', '媽媽', false],
    ]);
    expect(list[2].note).toContain('全聯');
    const later = activityViews(d.s, { me: 'mom', nowIso: new Date(NOW + 2 * 86400000).toISOString(), name });
    expect(later[0].undoable).toBe(false);
    expect(groupByDate(list, today)[0].label).toBe('今天');
  });
  it('用完補登顯示「用完」，日期用實際用完日', () => {
    const d = device();
    d.run(consumable('洗碗精', false, 3));
    d.run(mutations.markUsedUp(d.s, d.item('洗碗精'), { amount: 'all', date: '2026-11-10' }));
    const a = activityViews(d.s, { me: 'mom', nowIso: new Date(NOW).toISOString(), name }).find((x) => x.type === 'Use')!;
    expect(a).toMatchObject({ qtyText: '用完', date: '2026-11-10' });
    expect(groupByDate([a], today)[0].label).toBe('11/10');
  });
});

describe('丟棄與替換', () => {
  it('設備換新：顯示換成哪台、用了多久、修理花費；物品清單之外仍查得到，可恢復使用', () => {
    const d = device();
    const old = d.run(mutations.createAsset({ name: '吹風機', tags: [], locationId: null, serialNumber: null, purchaseDate: '2022-09-01', warrantyUntil: null }));
    d.run(mutations.createAsset({ name: 'Panasonic 吹風機', tags: [], locationId: null, serialNumber: null, purchaseDate: today, warrantyUntil: null }));
    const asset = () => d.item('吹風機').asset!;
    d.run(mutations.assetEvent(d.s, asset(), { type: 'Repair', eventDate: '2025-01-02', description: '換線', cost: 600 }));
    expect(mutations.assetEvent(d.s, asset(), { type: 'Dispose', eventDate: today, description: '', replacedByItemId: old.itemId })).toBe('不能替換成自己');
    d.run(mutations.assetEvent(d.s, asset(), { type: 'Dispose', eventDate: today, description: '', replacedByItemId: d.item('Panasonic 吹風機').id }));
    const v = disposalViews(d.s, name)[0];
    expect(v).toMatchObject({ kind: 'asset', name: '吹風機', label: '已替換', replacedBy: { name: 'Panasonic 吹風機' } });
    expect(v.detail).toContain('用了 4 年 2 個月');
    expect(v.detail).toContain('修理 1 次共 NT$ 600');
    d.run(mutations.reinstateAsset(d.s, asset()) as Mutation);
    expect(asset().status).toBe('InUse');
    expect(disposalViews(d.s, name)).toHaveLength(0);
    expect(mutations.reinstateAsset(d.s, asset())).toBe('這個設備還在使用中');
  });
  it('丟掉的耗材依最近買價推估金額，統計今年次數與最常丟', () => {
    const d = device();
    d.run(consumable('鮮奶'));
    d.run(mutations.purchase(d.s, { date: today, store: '', paymentMethod: 'Cash', ownerUserId: null, total: 190, lines: [{ itemId: d.item('鮮奶').id, quantity: 2, unit: '包', amount: 190 }] }));
    d.run(mutations.transaction(d.s, d.item('鮮奶'), { type: 'Discard', quantity: 1, unit: '包', reason: '過期' }));
    d.run(mutations.transaction(d.s, d.item('鮮奶'), { type: 'Discard', quantity: 1, unit: '包', reason: '過期' }));
    const list = disposalViews(d.s, name);
    expect(list[0]).toMatchObject({ kind: 'consumable', label: '過期', value: 95, byName: '媽媽' });
    expect(disposalStats(list, today)).toMatchObject({ count: 2, value: 190, top: { name: '鮮奶', times: 2 } });
  });
});

describe('到期總覽', () => {
  it('效期、保養、保固依已過期／7 天內／30 天內分組；丟棄的設備不列', () => {
    const d = device();
    d.run(consumable('優格', true));
    d.run(mutations.transaction(d.s, d.item('優格'), { type: 'In', quantity: 2, unit: '包', expiryDate: '2026-11-14' }));
    d.run(mutations.transaction(d.s, d.item('優格'), { type: 'In', quantity: 1, unit: '包', expiryDate: '2027-01-30' }));
    const ac = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: '2026-12-08' }));
    d.run(mutations.addSchedule(ac.assetId, { title: '清濾網', intervalDays: 90, startFrom: '2026-08-23' }));
    const fan = d.run(mutations.createAsset({ name: '電扇', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: '2026-11-20' }));
    d.run(mutations.assetEvent(d.s, d.item('電扇').asset!, { type: 'Dispose', eventDate: today, description: '' }));
    expect(fan.assetId).toBeTruthy();
    const list = dueViews(d.s, today);
    expect(list.map((x) => [x.kind, x.bucket, x.title])).toEqual([
      ['expiry', 'overdue', '優格'],
      ['maintenance', 'week', '冷氣・清濾網'],
      ['warranty', 'month', '冷氣・保固到期'],
    ]);
    expect(list[0].sub).toBe('過期 2 天・剩 2 包');
  });
});

describe('設備紀錄復原', () => {
  it('丟棄後復原：狀態改回原本的值、回到清單；保養後復原：排程日期與家計簿一起還原', () => {
    const d = device();
    const ac = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    d.run(mutations.addSchedule(ac.assetId, { title: '清濾網', intervalDays: 90, startFrom: '2026-08-23' }));
    const before = dueViews(d.s, today).filter((x) => x.kind === 'maintenance').map((x) => x.date);
    const fix = d.run(mutations.assetEvent(d.s, d.item('冷氣').asset!, { type: 'Maintenance', eventDate: today, description: '', cost: 500, scheduleId: d.s.entities.schedule && Object.keys(d.s.entities.schedule)[0] }));
    expect(dueViews(d.s, today).filter((x) => x.kind === 'maintenance').map((x) => x.date)).not.toEqual(before);
    d.run(fix.undo);
    expect(dueViews(d.s, today).filter((x) => x.kind === 'maintenance').map((x) => x.date)).toEqual(before);
    expect(Object.values(d.s.entities.entry ?? {}).filter((e) => !(e as { isDeleted?: boolean }).isDeleted)).toHaveLength(0);

    const gone = d.run(mutations.assetEvent(d.s, d.item('冷氣').asset!, { type: 'Dispose', eventDate: today, description: '' }));
    expect(d.item('冷氣').asset!.status).toBe('Disposed');
    d.run(gone.undo);
    expect(d.item('冷氣').asset!.status).toBe('InUse');
    expect(disposalViews(d.s, name)).toHaveLength(0);
  });
});

describe('設備狀態', () => {
  it('標記維修中 → 記一筆維修自動改回使用中；恢復使用與維修中都可復原', () => {
    const d = device();
    d.run(mutations.createAsset({ name: '洗衣機', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    const st = () => d.item('洗衣機').asset!.status;
    const r = d.run(mutations.setRepairing(d.item('洗衣機').asset!, true));
    expect(st()).toBe('Repairing');
    expect(mutations.setRepairing(d.item('洗衣機').asset!, true)).toBe('已經是維修中');
    d.run(r.undo);
    expect(st()).toBe('InUse');
    d.run(mutations.setRepairing(d.item('洗衣機').asset!, true));
    d.run(mutations.assetEvent(d.s, d.item('洗衣機').asset!, { type: 'Repair', eventDate: today, description: '換皮帶', cost: 800 }));
    expect(st()).toBe('InUse');

    d.run(mutations.assetEvent(d.s, d.item('洗衣機').asset!, { type: 'Sell', eventDate: today, description: '' }));
    expect(mutations.setRepairing(d.item('洗衣機').asset!, true)).toBe('這個設備已經不在使用');
    const back = d.run(mutations.reinstateAsset(d.s, d.item('洗衣機').asset!));
    expect(st()).toBe('InUse');
    d.run(back.undo);
    expect(st()).toBe('Sold');
    expect(disposalViews(d.s, name)).toHaveLength(1);
  });
});

describe('到期總覽左滑', () => {
  const setup = () => {
    const d = device();
    d.run(mutations.createConsumable({ name: '優格', baseUnit: '包', conversions: [], safetyStock: 3, trackExpiry: true, defaultLocationId: null, tags: [], initial: null } as never));
    d.run(mutations.transaction(d.s, d.item('優格'), { type: 'In', quantity: 2, unit: '包', expiryDate: '2026-11-20' }));
    d.run(mutations.transaction(d.s, d.item('優格'), { type: 'In', quantity: 3, unit: '包', expiryDate: '2026-11-14' }));
    const ac = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: '2026-12-08' }));
    d.run(mutations.addSchedule(ac.assetId, { title: '清濾網', intervalDays: 90, startFrom: '2026-08-23' }));
    return { d, assetId: ac.assetId };
  };
  const batchOf = (d: ReturnType<typeof device>, exp: string) => dueViews(d.s, today).find((x) => x.kind === 'expiry' && x.date === exp)!;

  it('已用完：只扣這一批（不走 FEFO），低於安全存量加入採購清單；復原一起撤銷', () => {
    const { d } = setup();
    const later = batchOf(d, '2026-11-20');
    const m = d.run(mutations.batchOut(d.s, d.item('優格'), later.batchId!, 'Use'));
    expect(d.item('優格').stock).toBe(3);
    expect(batchOf(d, '2026-11-20')).toBeUndefined();
    expect(batchOf(d, '2026-11-14')).toBeDefined();
    const tx = Object.values(d.s.entities.transaction).find((t) => (t as { id: string }).id === m.txId) as unknown as { type: string; quantityBase: number };
    expect(tx).toMatchObject({ type: 'Use', quantityBase: -2 });
    expect(Object.values(d.s.entities.shopping ?? {}).filter((r) => !(r as { isDeleted: boolean }).isDeleted)).toHaveLength(0); // 3 不低於 3
    const m2 = d.run(mutations.batchOut(d.s, d.item('優格'), batchOf(d, '2026-11-14').batchId!, 'Discard'));
    expect(d.item('優格').stock).toBe(0);
    expect(Object.values(d.s.entities.shopping ?? {}).filter((r) => !(r as { isDeleted: boolean }).isDeleted)).toHaveLength(1);
    d.run(mutations.undoTransaction(d.s, m2.txId));
    expect(d.item('優格').stock).toBe(3);
    expect(Object.values(d.s.entities.shopping ?? {}).filter((r) => !(r as { isDeleted: boolean }).isDeleted)).toHaveLength(0);
    // 已經沒有庫存的批次
    expect(mutations.batchOut(d.s, d.item('優格'), later.batchId!, 'Use')).toContain('沒有庫存');
  });

  it('保養：延後 7 天、略過這次（從今天重算），都可還原', () => {
    const { d } = setup();
    const sch = () => Object.values(d.s.entities.schedule)[0] as unknown as { id: string; nextDueAt: string; intervalDays: number; assetId: string; type: string; title: string; lastDoneAt: string | null; isDeleted: boolean };
    expect(sch().nextDueAt).toBe('2026-11-21');
    d.run(mutations.postponeSchedule(sch()));
    expect(sch().nextDueAt).toBe('2026-11-28');
    d.run(mutations.setScheduleDue(sch().id, '2026-11-21'));
    expect(sch().nextDueAt).toBe('2026-11-21');
    d.run(mutations.skipSchedule(sch(), today));
    expect(sch().nextDueAt).toBe('2027-02-14');
    expect(sch().lastDoneAt).toBe('2026-08-23'); // 略過不算完成
    expect(dueViews(d.s, today).some((x) => x.kind === 'maintenance')).toBe(false);
    expect(mutations.postponeSchedule(sch(), 0)).toContain('大於 0');
  });

  it('保固不再提醒：到期總覽不列，恢復後再出現；保固日期不變', () => {
    const { d, assetId } = setup();
    expect(dueViews(d.s, today).some((x) => x.kind === 'warranty')).toBe(true);
    d.run(mutations.setWarrantyReminder(assetId, true));
    expect(dueViews(d.s, today).some((x) => x.kind === 'warranty')).toBe(false);
    expect(d.item('冷氣').asset?.warrantyUntil).toBe('2026-12-08');
    d.run(mutations.setWarrantyReminder(assetId, false));
    expect(dueViews(d.s, today).some((x) => x.kind === 'warranty')).toBe(true);
  });
});

describe('歷史補齊', () => {
  it('已買：清單內標計畫內，清單外帶原因；可依商店與人顯示', () => {
    const d = device();
    d.run(consumable('洗衣精'));
    const sh = d.run(mutations.addShopping({ itemId: d.item('洗衣精').id, name: '洗衣精', quantity: 1, unit: '包' }));
    d.run(mutations.purchase(d.s, { date: today, store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 200, lines: [
      { itemId: d.item('洗衣精').id, quantity: 1, unit: '包', amount: 159, shoppingListItemId: sh.ids!.id },
      { itemId: null, freeText: '香蕉', quantity: 1, unit: '串', amount: 41, unplannedReason: 'Impulse' },
    ] }));
    const b = boughtViews(d.s, name, 90, today);
    expect(b.map((x) => [x.name, x.planned, x.reason, x.store, x.byName])).toEqual(expect.arrayContaining([
      ['洗衣精', true, null, '全聯', '媽媽'],
      ['香蕉', false, 'Impulse', '全聯', '媽媽'],
    ]));
    expect(b).toHaveLength(2);
    expect(boughtViews(d.s, name, 90, '2027-06-01')).toHaveLength(0);
  });
  it('已處理的通知要記下標題才列出；存入明細與條碼', () => {
    const d = device();
    d.run(mutations.notifyState('mom', 'stock:a', { state: 'Done', title: '衛生紙不足', body: '剩 1 包', category: 'Stock', handledAt: new Date(NOW).toISOString() }));
    d.run(mutations.notifyState('mom', 'stock:b', { state: 'Dismissed' }));
    d.run(mutations.notifyState('dad', 'stock:c', { state: 'Done', title: '別人的', handledAt: new Date(NOW).toISOString() }));
    expect(handledNotices(d.s, 'mom', new Date(NOW).toISOString()).map((h) => h.title)).toEqual(['衛生紙不足']);
    expect(handledNotices(d.s, 'mom', new Date(NOW + 40 * 86400000).toISOString())).toHaveLength(0);

    const g = d.run(mutations.saveGoal(null, { name: '旅行', targetAmount: 80000, targetDate: '2027-07-01', color: 'plans', startDate: today }) as Mutation);
    const goalId = g.ops[0].entityId;
    d.run(mutations.deposit({ id: goalId, name: '旅行' }, 5000, '2026-10-05', 'dad'));
    d.run(mutations.deposit({ id: goalId, name: '旅行' }, 5000, '2026-11-05', 'mom'));
    expect(depositsOf(d.s, goalId, name).map((x) => [x.date, x.byName])).toEqual([['2026-11-05', '媽媽'], ['2026-10-05', '爸爸']]);

    d.run(consumable('衛生紙'));
    d.run(mutations.bindBarcode('4710088412345', d.item('衛生紙').id, '串', '舒潔'));
    expect(barcodesOf(d.s, d.item('衛生紙').id).barcodes).toHaveLength(1);
    d.run(mutations.unbindBarcode('bc:4710088412345'));
    expect(barcodesOf(d.s, d.item('衛生紙').id).barcodes).toHaveLength(0);
    d.run(mutations.restoreBarcode('bc:4710088412345'));
    expect(barcodesOf(d.s, d.item('衛生紙').id).barcodes).toHaveLength(1);
  });
});
