import { applyOp, emptyMaterialized, HlcClock, type InvoiceParsed, type Op } from '@home/shared';
import { dueViews } from '../src/data/history';
import { homeSummary, itemViews, ItemRow } from '../src/modules/inventory/data';
import { entryViews, shoppingViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { filterPurchases, groupPurchasesByMonth, itemPurchaseHistory, purchaseDetail, purchaseIdByOperation, purchaseViews } from '../src/modules/inventory/purchases';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = Date.parse('2026-11-16T02:00:00Z');
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T, author = 'mom'): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author } as Op));
      return mu as Exclude<T, string>;
    },
    item(name: string) { return itemViews(this.s).find((i) => i.name === name)! as ItemRow; },
  };
}
const names: Record<string, string> = { mom: '媽媽' };
const name = (id: string | null) => (id ? names[id] ?? null : null);
const today = '2026-11-16';
const consumable = (n: string, opts: { qty?: number; trackExpiry?: boolean; safety?: number | null; unit?: string } = {}) =>
  mutations.createConsumable({ name: n, baseUnit: opts.unit ?? '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: opts.safety ?? null, trackExpiry: opts.trackExpiry ?? false, defaultLocationId: null, tags: [], initial: opts.qty ? { quantity: opts.qty, unit: opts.unit ?? '包', expiryDate: null, locationId: null } : undefined });
const invoice = (number: string, total: number): InvoiceParsed => ({ number, date: today, randomCode: '1234', salesAmount: total, totalAmount: total, buyerId: '00000000', sellerId: '12345678', itemCount: 2, encoding: 1, lines: [] } as unknown as InvoiceParsed);

describe('採購紀錄：來源', () => {
  it('寫入來源與發票原始品名；舊資料沒有來源時推算', () => {
    const d = device();
    d.run(consumable('衛生紙', { qty: 4 }));
    d.run(mutations.createLocation({ name: '浴室櫃', parentId: null }, 0));
    const inv = d.run(mutations.saveInvoice(d.s, {
      invoice: invoice('AB12345678', 257), store: '全聯', paymentMethod: 'Card', ownerUserId: null,
      lines: [
        { name: '舒潔抽取式衛生紙100抽x12包', quantity: 1, unitPrice: 219, itemId: d.item('衛生紙').id, unit: '串', perUnit: 1, remember: false, shoppingListItemId: null },
        { name: '香蕉', quantity: 1, unitPrice: 38, itemId: null, unit: '件', perUnit: 1, remember: false, shoppingListItemId: null },
      ],
    }, () => '家人'));
    const v = purchaseViews(d.s, name);
    expect(v[0]).toMatchObject({ source: 'Invoice', invoiceNumber: 'AB12345678', total: 257, lineCount: 2, stocked: 1, ledgerOnly: 1, unmapped: 1, createdByName: '媽媽' });
    const det = purchaseDetail(d.s, inv.purchaseId, name)!;
    expect(det.lines[0]).toMatchObject({ name: '衛生紙', sourceName: '舒潔抽取式衛生紙100抽x12包' });

    // 補登、採購清單、助手
    const manual = d.run(mutations.purchase(d.s, { date: today, store: '市場', paymentMethod: 'Cash', ownerUserId: null, total: null, lines: [{ itemId: null, freeText: '青菜', quantity: 1, unit: '把' }] }));
    expect(purchaseDetail(d.s, manual.purchaseId, name)!.source).toBe('Manual');

    // 舊資料：沒有 source 欄位
    d.run(mutations.addShopping({ itemId: d.item('衛生紙').id, name: '衛生紙', quantity: 1, unit: '串' }));
    const list = shoppingViews(d.s, () => '');
    const old = d.run(mutations.purchase(d.s, { date: today, store: '家樂福', paymentMethod: 'Cash', ownerUserId: null, total: 100, lines: [{ itemId: d.item('衛生紙').id, quantity: 1, unit: '串', amount: 100, shoppingListItemId: list[0].id }] }));
    d.run({ label: '舊資料', ops: [{ entity: 'purchase', entityId: old.purchaseId, kind: 'patch', fields: { source: null } }] });
    expect(purchaseDetail(d.s, old.purchaseId, name)!.source).toBe('Shopping');
    d.run({ label: '舊資料', ops: [{ entity: 'purchase', entityId: inv.purchaseId, kind: 'patch', fields: { source: null } }] });
    expect(purchaseDetail(d.s, inv.purchaseId, name)!.source).toBe('Invoice');
    d.run({ label: '舊資料', ops: [{ entity: 'purchase', entityId: manual.purchaseId, kind: 'patch', fields: { source: null } }] });
    expect(purchaseDetail(d.s, manual.purchaseId, name)!.source).toBe('Manual');
    const lineId = Object.values(d.s.entities.purchaseLine).find((l) => l.purchaseId === manual.purchaseId)!.id;
    d.run({ label: '舊資料', ops: [{ entity: 'purchaseLine', entityId: lineId, kind: 'patch', fields: { sourceMessageId: '00000000-0000-4000-8000-999999999999' } }] });
    expect(purchaseDetail(d.s, manual.purchaseId, name)!.source).toBe('Assistant');
  });
});

describe('採購紀錄：清單', () => {
  it('依月分組附月總額；搜尋商店、品項、發票號碼；篩選待補金額與只記帳', () => {
    const d = device();
    d.run(consumable('鮮奶'));
    d.run(mutations.purchase(d.s, { date: '2026-10-27', store: '好市多', paymentMethod: 'Card', ownerUserId: null, total: 3488, lines: [{ itemId: d.item('鮮奶').id, quantity: 2, unit: '包', amount: 3488 }] }));
    d.run(mutations.purchase(d.s, { date: '2026-11-03', store: '市場', paymentMethod: 'Cash', ownerUserId: null, total: null, lines: [{ itemId: d.item('鮮奶').id, quantity: 1, unit: '包' }] }));
    d.run(mutations.saveInvoice(d.s, { invoice: invoice('CD87654321', 85), store: '7-ELEVEN', paymentMethod: 'Cash', ownerUserId: null, lines: [{ name: '御飯糰', quantity: 1, unitPrice: 85, itemId: null, unit: '件', perUnit: 1, remember: false, shoppingListItemId: null }] }, () => ''));
    const all = purchaseViews(d.s, name);
    expect(all.map((p) => p.store)).toEqual(['7-ELEVEN', '市場', '好市多']);
    const groups = groupPurchasesByMonth(all);
    expect(groups.map((g) => [g.month, g.rows.length, g.total])).toEqual([['2026-11', 2, 85], ['2026-10', 1, 3488]]);
    expect(filterPurchases(all, '', 'pending').map((p) => p.store)).toEqual(['市場']);
    expect(filterPurchases(all, '', 'invoice').map((p) => p.store)).toEqual(['7-ELEVEN']);
    expect(filterPurchases(all, '', 'unmapped').map((p) => p.store)).toEqual(['7-ELEVEN']);
    expect(filterPurchases(all, 'cd-8765', 'all').map((p) => p.store)).toEqual(['7-ELEVEN']);
    expect(filterPurchases(all, '鮮奶', 'all')).toHaveLength(2);
    expect(filterPurchases(all, '飯糰', 'all')).toHaveLength(1);
    expect(filterPurchases(all, '好市', 'all')).toHaveLength(1);
  });
});

describe('這次採購：入庫結果', () => {
  it('耗材的位置、入庫前後庫存、未填效期、劃掉清單；設備保固；只記帳', () => {
    const d = device();
    const loc = d.run(mutations.createLocation({ name: '冰箱', parentId: null }, 0));
    d.run(mutations.createConsumable({ name: '鮮奶', baseUnit: '瓶', conversions: [], safetyStock: 2, trackExpiry: true, defaultLocationId: loc.ids!.id, tags: [] }));
    d.run(consumable('衛生紙', { qty: 4 }));
    d.run(mutations.createAsset({ name: '吹風機', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    d.run(mutations.addShopping({ itemId: d.item('衛生紙').id, name: '衛生紙', quantity: 1, unit: '串' }));
    const shop = shoppingViews(d.s, () => '');
    const p = d.run(mutations.purchase(d.s, {
      date: today, store: '全聯', paymentMethod: 'Card', ownerUserId: null, total: null, source: 'Shopping',
      lines: [
        { itemId: d.item('衛生紙').id, quantity: 1, unit: '串', amount: 219, shoppingListItemId: shop[0].id },
        { itemId: d.item('鮮奶').id, quantity: 2, unit: '瓶', amount: 190 },
        { itemId: d.item('吹風機').id, quantity: 1, unit: '台', amount: 680 },
        { itemId: null, freeText: '香蕉', quantity: 1, unit: '串', amount: 38 },
      ],
    }));
    const det = purchaseDetail(d.s, p.purchaseId, name)!;
    expect(det).toMatchObject({ store: '全聯', total: 1127, source: 'Shopping', counts: { stocked: 2, assets: 1, ledgerOnly: 1 }, category: 'daily' });
    expect(det.lines[0]).toMatchObject({ kind: 'consumable', shoppingDone: true, stock: { quantityBase: 12, before: 4, after: 16, expiryMissing: false, location: '' } });
    expect(det.lines[1]).toMatchObject({ kind: 'consumable', shoppingDone: false, stock: { before: 0, after: 2, expiryMissing: true, location: '冰箱' } });
    expect(det.lines[2]).toMatchObject({ kind: 'asset', asset: { count: 1, warrantyUntil: null } });
    expect(det.lines[3]).toMatchObject({ kind: 'ledger', name: '香蕉', noStock: false });
    expect(purchaseIdByOperation(d.s, p.operationId)).toBe(p.purchaseId);
    // 家人用掉一些：撤銷前提示
    d.run(mutations.transaction(d.s, d.item('衛生紙'), { type: 'Use', quantity: 14, unit: '包' }));
    expect(purchaseDetail(d.s, p.purchaseId, name)!.lines[0].stock).toMatchObject({ usedSince: 10, before: 0, after: 2 });
  });

  it('補效期：套用到這次入庫的批次，必要時開啟追蹤效期；可復原', () => {
    const d = device();
    d.run(consumable('優格'));
    const p = d.run(mutations.purchase(d.s, { date: today, store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 60, lines: [{ itemId: d.item('優格').id, quantity: 2, unit: '包', amount: 60 }] }));
    expect(mutations.setPurchaseExpiry(d.s, p.operationId, d.item('優格').id, '2026-13-01')).toBe('請輸入正確的日期');
    const m = d.run(mutations.setPurchaseExpiry(d.s, p.operationId, d.item('優格').id, '2026-11-23'));
    expect(d.item('優格').trackExpiry).toBe(true);
    expect(purchaseDetail(d.s, p.purchaseId, name)!.lines[0].stock).toMatchObject({ expiryDate: '2026-11-23', expiryMissing: false });
    d.run(m.revert);
    expect(d.item('優格').trackExpiry).toBe(false);
    expect(purchaseDetail(d.s, p.purchaseId, name)!.lines[0].stock!.expiryDate).toBeNull();
    d.run(mutations.undoPurchase(d.s, p.operationId));
    expect(mutations.setPurchaseExpiry(d.s, p.operationId, d.item('優格').id, '2026-11-23')).toBe('這次採購的入庫已被撤銷');
  });

  it('只記帳品項：新建耗材入庫、對應現有物品、維持只記帳；撤銷整筆一起撤銷', () => {
    const d = device();
    d.run(consumable('香蕉', { unit: '串' }));
    const p = d.run(mutations.purchase(d.s, {
      date: today, store: '市場', paymentMethod: 'Cash', ownerUserId: null, total: 200,
      lines: [{ itemId: null, freeText: '芭樂', quantity: 3, unit: '顆', amount: 90 }, { itemId: null, freeText: '香蕉一串', quantity: 1, unit: '把', amount: 50 }, { itemId: null, freeText: '雞排', quantity: 1, unit: '份', amount: 60 }],
    }));
    const lines = purchaseDetail(d.s, p.purchaseId, name)!.lines;
    const created = d.run(mutations.mapPurchaseLine(d.s, lines[0].id, { kind: 'new', name: '芭樂' }));
    expect(d.item('芭樂')).toMatchObject({ baseUnit: '顆' });
    expect(itemViews(d.s).find((i) => i.name === '芭樂')!.stock).toBe(3);
    // 單位對不上時用物品的基本單位
    d.run(mutations.mapPurchaseLine(d.s, lines[1].id, { kind: 'existing', itemId: d.item('香蕉').id }));
    expect(itemViews(d.s).find((i) => i.name === '香蕉')!.stock).toBe(1);
    const nostock = d.run(mutations.mapPurchaseLine(d.s, lines[2].id, { kind: 'noStock' }));
    let det = purchaseDetail(d.s, p.purchaseId, name)!;
    expect(det.lines.map((l) => [l.kind, l.name, l.noStock])).toEqual([['consumable', '芭樂', false], ['consumable', '香蕉', false], ['ledger', '雞排', true]]);
    expect(det.lines[1]).toMatchObject({ unit: '串', stock: { after: 1 } });
    expect(purchaseViews(d.s, name)[0]).toMatchObject({ stocked: 2, ledgerOnly: 1, unmapped: 0 });
    expect(mutations.mapPurchaseLine(d.s, lines[0].id, { kind: 'existing', itemId: d.item('香蕉').id })).toBe('這個品項已經對應到物品');
    d.run(nostock.revert);
    expect(purchaseViews(d.s, name)[0].unmapped).toBe(1);
    d.run(created.revert);
    det = purchaseDetail(d.s, p.purchaseId, name)!;
    expect(det.lines[0]).toMatchObject({ kind: 'ledger', name: '芭樂', unit: '顆' });
    expect(itemViews(d.s).find((i) => i.name === '芭樂')).toBeUndefined();
    d.run(mutations.undoPurchase(d.s, p.operationId));
    expect(itemViews(d.s).find((i) => i.name === '香蕉')!.stock).toBe(0);
  });

  it('撤銷整筆後可以復原：入庫、帳目、清單劃掉都回來', () => {
    const d = device();
    d.run(consumable('洗衣精', { qty: 1, safety: 2 }));
    d.run(mutations.transaction(d.s, d.item('洗衣精'), { type: 'Use', quantity: 1, unit: '包' }));
    const shop = shoppingViews(d.s, () => '');
    expect(shop).toHaveLength(1);
    const p = d.run(mutations.purchase(d.s, { date: today, store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 159, lines: [{ itemId: d.item('洗衣精').id, quantity: 2, unit: '包', amount: 159, shoppingListItemId: shop[0].id }] }));
    expect(mutations.restorePurchase(d.s, p.operationId)).toBe('找不到可以復原的採購');
    d.run(mutations.undoPurchase(d.s, p.operationId));
    expect(purchaseDetail(d.s, p.purchaseId, name)).toBeNull();
    expect(itemViews(d.s)[0].stock).toBe(0);
    expect(shoppingViews(d.s, () => '')).toHaveLength(1);
    d.run(mutations.restorePurchase(d.s, p.operationId));
    expect(itemViews(d.s)[0].stock).toBe(2);
    expect(shoppingViews(d.s, () => '')).toHaveLength(0);
    expect(entryViews(d.s, 'mom', () => null)).toHaveLength(1);
    expect(purchaseDetail(d.s, p.purchaseId, name)!.lines[0]).toMatchObject({ shoppingDone: true, stock: { after: 2 } });
    // 再撤銷一次也可以
    d.run(mutations.undoPurchase(d.s, p.operationId));
    expect(itemViews(d.s)[0].stock).toBe(0);
  });
});

describe('物品的購買紀錄', () => {
  it('每基本單位價格、這次比平均、各店最低價、購買間隔推估', () => {
    const d = device();
    d.run(consumable('衛生紙'));
    const buy = (date: string, store: string, qty: number, unit: string, amount: number | null) =>
      d.run(mutations.purchase(d.s, { date, store, paymentMethod: 'Cash', ownerUserId: null, total: amount, lines: [{ itemId: d.item('衛生紙').id, quantity: qty, unit, amount }] }));
    expect(itemPurchaseHistory(d.s, d.item('衛生紙').id).interval).toBeNull();
    buy('2026-09-08', '全聯', 1, '串', 240);
    expect(itemPurchaseHistory(d.s, d.item('衛生紙').id).interval).toBeNull();
    buy('2026-10-02', '全聯', 1, '串', 229);
    buy('2026-10-27', '好市多', 3, '串', 679);
    buy('2026-11-05', '7-ELEVEN', 2, '包', 49);
    buy('2026-11-16', '全聯', 1, '串', 219);
    const h = itemPurchaseHistory(d.s, d.item('衛生紙').id);
    expect(h.entries[0]).toMatchObject({ date: '2026-11-16', baseQty: 12, unitPrice: 18.3 });
    expect(h.recent).toEqual([20, 19.1, 18.9, 24.5, 18.3]);
    expect(h.latest).toBe(18.3);
    expect(h.vsAverage).toBe(-0.11);
    expect(h.stores).toEqual([{ store: '全聯', min: 18.3, count: 3 }, { store: '好市多', min: 18.9, count: 1 }, { store: '7-ELEVEN', min: 24.5, count: 1 }]);
    expect(h.interval).toEqual({ days: 17, count: 5 });
    // 沒填金額的不算單價，但算購買次數
    buy('2026-11-20', '市場', 1, '串', null);
    const h2 = itemPurchaseHistory(d.s, d.item('衛生紙').id);
    expect(h2.latest).toBe(18.3);
    expect(h2.entries[0].unitPrice).toBeNull();
    expect(h2.interval!.count).toBe(6);
  });
});

describe('到期總覽入口', () => {
  it('只有保固快到期時首頁沒有卡片，物品頁「到期」仍有數字', () => {
    const d = device();
    d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: '2026-12-01' }));
    const home = homeSummary(d.s, today);
    expect(home.expiringSoon).toHaveLength(0);
    expect(home.maintenanceDue).toHaveLength(0);
    expect(dueViews(d.s, today).map((x) => x.kind)).toEqual(['warranty']);
  });
});
