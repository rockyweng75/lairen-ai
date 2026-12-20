import { applyOp, emptyMaterialized, generateKey, HlcClock, openJson, sealJson, type Op } from '@home/shared';
import { webcrypto } from 'crypto';
import { itemViews, ItemRow } from '../src/modules/inventory/data';
import { entryViews, monthSummary, pendingAmounts, shoppingViews, type EntryFields } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
if (!globalThis.crypto) (globalThis as unknown as { crypto: unknown }).crypto = webcrypto;

function device(name: string) {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock(name, undefined, () => (t += 10));
  const ops: Op[] = [];
  const key = generateKey();
  return {
    m, ops, member: `member-${name}`,
    get s(): SyncState {
      return { entities: m.entities };
    },
    seal: (f: EntryFields) => sealJson(key, f),
    open: (x: string) => {
      try {
        return openJson<EntryFields>(key, x);
      } catch {
        return null;
      }
    },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      const o = (mu as Mutation).ops.map((d, i) => ({ ...d, id: `${name}-${seq + 1}-${i}`, device: name, seq: ++seq, hlc: clock.tick(), author: `member-${name}` }));
      o.forEach((x) => applyOp(m, x));
      ops.push(...o);
      return mu as Exclude<T, string>;
    },
    receive(list: Op[]) {
      list.forEach((x) => {
        applyOp(m, x);
        clock.receive(x.hlc);
      });
    },
  };
}
const nameOf = () => '家人';
const consumable = (name: string, qty: number, safety: number | null) =>
  mutations.createConsumable({ name, baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: safety, trackExpiry: false, defaultLocationId: null, tags: [], initial: qty ? { quantity: qty, unit: '包', expiryDate: null, locationId: null } : undefined });

describe('採購清單自動加入', () => {
  it('低於安全存量自動加入且不重複；兩台裝置同時加入只顯示一筆', () => {
    const a = device('A');
    a.run(consumable('衛生紙', 30, 24));
    const item = itemViews(a.s)[0] as ItemRow;
    a.run(mutations.transaction(a.s, item, { type: 'Use', quantity: 5, unit: '包' }));
    expect(shoppingViews(a.s, nameOf)).toHaveLength(0);
    a.run(mutations.transaction(a.s, item, { type: 'Use', quantity: 5, unit: '包' }));
    let list = shoppingViews(a.s, nameOf);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: '衛生紙', source: 'Auto', quantity: 28, unit: '包' });
    expect(list[0].note).toContain('安全存量 24 包');
    a.run(mutations.transaction(a.s, item, { type: 'Use', quantity: 1, unit: '包' }));
    expect(shoppingViews(a.s, nameOf)).toHaveLength(1);

    // 兩台裝置同時低於標準
    const b = device('B');
    const c = device('C');
    b.run(consumable('洗衣精', 3, 2));
    c.receive(b.ops);
    const x = itemViews(b.s)[0] as ItemRow;
    const n = b.ops.length;
    b.run(mutations.transaction(b.s, x, { type: 'Use', quantity: 2, unit: '包' }));
    c.run(mutations.transaction(c.s, x, { type: 'Use', quantity: 2, unit: '包' }));
    b.receive(c.ops.slice(n));
    list = shoppingViews(b.s, nameOf);
    expect(list.filter((r) => r.name === '洗衣精')).toHaveLength(1);
  });

  it('調高安全存量後低於標準也會加入', () => {
    const a = device('A');
    a.run(consumable('牙膏', 2, null));
    const item = itemViews(a.s)[0] as ItemRow;
    a.run(mutations.updateItem(item, { safetyStock: 3 }, a.s));
    expect(shoppingViews(a.s, nameOf)).toHaveLength(1);
  });
});

describe('完成採購', () => {
  it('一次寫入入庫、劃掉清單、待補金額帳目；整筆復原', () => {
    const a = device('A');
    a.run(consumable('衛生紙', 8, 24));
    const item = itemViews(a.s)[0] as ItemRow;
    a.run(mutations.transaction(a.s, item, { type: 'Use', quantity: 1, unit: '包' }));
    a.run(mutations.addShopping({ itemId: null, name: '雞蛋', quantity: 1, unit: '盒' }));
    const list = shoppingViews(a.s, nameOf);
    expect(list).toHaveLength(2);
    const p = a.run(mutations.purchase(a.s, {
      date: '2026-11-13', store: '全聯', paymentMethod: 'MobilePay', ownerUserId: null, total: null,
      lines: list.map((r) => ({ itemId: r.itemId, freeText: r.itemId ? null : r.name, quantity: r.itemId ? 2 : 1, unit: r.itemId ? '串' : '盒', shoppingListItemId: r.id })),
    }));
    expect(itemViews(a.s)[0].stock).toBe(31);
    expect(shoppingViews(a.s, nameOf)).toHaveLength(0);
    const entries = entryViews(a.s, a.member, a.open);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ amount: null, source: 'Purchase', note: '全聯・衛生紙、雞蛋' });
    expect(pendingAmounts(entries)).toHaveLength(1);
    expect(monthSummary(entries, '2026-11').expense).toBe(0);

    a.run(mutations.undoPurchase(a.s, p.operationId));
    expect(itemViews(a.s)[0].stock).toBe(7);
    expect(shoppingViews(a.s, nameOf)).toHaveLength(2);
    expect(entryViews(a.s, a.member, a.open)).toHaveLength(0);
  });

  it('補登：清單外品項記非計畫原因、只記帳品項；刪除帳目不影響庫存；補上金額', () => {
    const a = device('A');
    a.run(consumable('鮮奶', 0, null));
    const item = itemViews(a.s)[0] as ItemRow;
    a.run(mutations.purchase(a.s, {
      date: '2026-11-10', store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: null,
      lines: [
        { itemId: item.id, quantity: 2, unit: '包', amount: 190, unplannedReason: 'Promotion' },
        { itemId: null, freeText: '洋芋片', quantity: 2, unit: '包', amount: 118, unplannedReason: 'Impulse' },
      ],
    }));
    const lines = Object.values(a.s.entities.purchaseLine);
    expect(lines.map((l) => l.unplannedReason).sort()).toEqual(['Impulse', 'Promotion']);
    const [entry] = entryViews(a.s, a.member, a.open);
    expect(entry.amount).toBe(308);
    expect(monthSummary(entryViews(a.s, a.member, a.open), '2026-11')).toMatchObject({ expense: 308, balance: -308 });
    a.run(mutations.deleteEntry(entry.id));
    expect(itemViews(a.s)[0].stock).toBe(2);
    expect(entryViews(a.s, a.member, a.open)).toHaveLength(0);
  });
});

describe('個人帳', () => {
  it('只有本人看得到；同步到其他家人的裝置也解不開', () => {
    const a = device('A');
    const b = device('B');
    a.run(mutations.addEntry({ type: 'Expense', amount: 150, date: '2026-11-09', category: 'dining', paymentMethod: 'MobilePay', note: '咖啡', source: 'Manual', sourceRefId: null }, a.member, a.seal));
    a.run(mutations.addEntry({ type: 'Expense', amount: 860, date: '2026-11-10', category: 'dining', paymentMethod: 'CreditCard', note: '家庭晚餐', source: 'Manual', sourceRefId: null }, null));
    b.receive(a.ops);
    expect(entryViews(a.s, a.member, a.open).map((e) => e.note).sort()).toEqual(['咖啡', '家庭晚餐']);
    expect(entryViews(b.s, b.member, b.open).map((e) => e.note)).toEqual(['家庭晚餐']);
    // 原始資料裡看不到明文
    expect(JSON.stringify(b.s.entities.ledgerEntry)).not.toContain('咖啡');
    // 改成共用
    const coffee = entryViews(a.s, a.member, a.open).find((e) => e.note === '咖啡')!;
    a.run(mutations.updateEntry(coffee, { ...coffee, amount: 160 }, null));
    b.receive(a.ops.slice(-1));
    expect(entryViews(b.s, b.member, b.open).find((e) => e.note === '咖啡')?.amount).toBe(160);
  });
});

import { parseInvoiceLeft, toBase64Url } from '@home/shared';
import { findAlias, findBarcode } from '../src/modules/inventory/scan';

const hex = (n: number) => n.toString(16).toUpperCase().padStart(8, '0');
const invoiceText = (number = 'AB12345678') =>
  `${number}1151113${'1234'}${hex(260)}${hex(273)}00000000${'12345678'}${'A'.repeat(24)}:**********:2:2:1:衛生紙12捲:2:89:洋芋片:1:95`;

describe('發票', () => {
  it('配對品項入庫、未配對只記帳、金額＝發票總額、記住對應；重複發票擋下；復原後可再登錄', () => {
    const a = device('A');
    a.run(consumable('衛生紙', 3, 24));
    const tissue = itemViews(a.s)[0] as ItemRow;
    a.run(mutations.transaction(a.s, tissue, { type: 'Use', quantity: 1, unit: '包' }));
    const pendingId = shoppingViews(a.s, nameOf)[0].id;
    const inv = parseInvoiceLeft(invoiceText())!;
    const lines = [
      { name: '衛生紙12捲', quantity: 2, unitPrice: 89, itemId: tissue.id, unit: '包', perUnit: 12, remember: true, shoppingListItemId: pendingId },
      { name: '洋芋片', quantity: 1, unitPrice: 95, itemId: null, unit: '件', perUnit: 1, remember: false, shoppingListItemId: null },
    ];
    const m = a.run(mutations.saveInvoice(a.s, { invoice: inv, store: '全聯', paymentMethod: 'MobilePay', ownerUserId: null, lines }, nameOf));
    expect(itemViews(a.s)[0].stock).toBe(26);
    expect(shoppingViews(a.s, nameOf)).toHaveLength(0);
    const [entry] = entryViews(a.s, a.member, a.open);
    expect(entry).toMatchObject({ amount: 273, date: '2026-11-13', note: '全聯・衛生紙、洋芋片' });
    expect(findAlias(a.s, '12345678', '衛生紙 12捲')).toMatchObject({ itemId: tissue.id, perUnit: 12 });

    expect(mutations.saveInvoice(a.s, { invoice: inv, store: '全聯', paymentMethod: 'MobilePay', ownerUserId: null, lines }, nameOf)).toMatch('這張發票已在');
    a.run(mutations.undoPurchase(a.s, m.operationId));
    expect(itemViews(a.s)[0].stock).toBe(2);
    expect(findAlias(a.s, '12345678', '衛生紙12捲')).toBeUndefined();
    expect(typeof mutations.saveInvoice(a.s, { invoice: inv, store: '全聯', paymentMethod: 'MobilePay', ownerUserId: null, lines }, nameOf)).toBe('object');
    void toBase64Url;
  });

  it('條碼綁定家庭內唯一：兩台裝置綁定同一條碼合併成一筆', () => {
    const a = device('A');
    const b = device('B');
    a.run(consumable('衛生紙', 3, null));
    a.run(consumable('面紙', 3, null));
    b.receive(a.ops);
    const [x, y] = itemViews(a.s);
    const n = a.ops.length;
    a.run(mutations.bindBarcode('4710088432018', x.id, '串', null));
    b.run(mutations.bindBarcode('4710088432018', y.id, '包', null));
    a.receive(b.ops.slice(-1));
    b.receive(a.ops.slice(n));
    expect(Object.keys(a.s.entities.itemBarcode)).toHaveLength(1);
    expect(findBarcode(a.s, '4710088432018')?.itemId).toBe(findBarcode(b.s, '4710088432018')?.itemId);
  });
});

import { budgetsFor, unplannedFor } from '../src/modules/ledger/data';
describe('預算與報表資料', () => {
  it('預算儲存與刪除；非計畫購買統計只算共用；個人採購不留明文金額', () => {
    const a = device('A');
    a.run(mutations.setBudgets('2026-11', { dining: 8000, daily: 6000, fun: 0 }));
    expect(budgetsFor(a.s, '2026-11')).toEqual({ dining: 8000, daily: 6000 });
    a.run(mutations.setBudgets('2026-11', { daily: 0 }));
    expect(budgetsFor(a.s, '2026-11')).toEqual({ dining: 8000 });
    a.run(mutations.purchase(a.s, { date: '2026-11-10', store: '', paymentMethod: 'Cash', ownerUserId: null, total: null, lines: [{ itemId: null, freeText: '洋芋片', quantity: 1, unit: '包', amount: 59, unplannedReason: 'Impulse' }] }));
    a.run(mutations.purchase(a.s, { date: '2026-11-11', store: '', paymentMethod: 'Cash', ownerUserId: a.member, seal: a.seal, total: null, lines: [{ itemId: null, freeText: '公仔', quantity: 1, unit: '個', amount: 999, unplannedReason: 'Impulse' }] }));
    expect(unplannedFor(a.s, '2026-11')).toEqual({ count: 1, amount: 59 });
    expect(JSON.stringify(a.s.entities.purchase)).not.toContain('999');
    expect(JSON.stringify(a.s.entities.purchaseLine)).not.toContain('999');
    expect(entryViews(a.s, a.member, a.open).find((e) => e.ownerUserId)?.amount).toBe(999);
  });
});
