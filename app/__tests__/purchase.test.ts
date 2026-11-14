import { applyOp, emptyMaterialized, generateKey, HlcClock, openJson, sealJson, type Op } from '@home/shared';
import { webcrypto } from 'crypto';
import { itemViews, ItemRow } from '../src/data/inventory';
import { entryViews, monthSummary, pendingAmounts, shoppingViews, type EntryFields } from '../src/data/ledger';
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
