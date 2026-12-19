import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { itemViews } from '../src/modules/inventory/data';
import { shoppingViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { exactItemMatch, normalizeItemName, resolveShoppingInput } from '../src/modules/inventory/shoppingMatch';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

const items = [
  { id: 'tp', name: '衛生紙', baseUnit: '包' },
  { id: 'aa', name: 'AA 電池', baseUnit: '顆' },
  { id: 'tp2', name: '廚房紙巾', baseUnit: '捲' },
];

describe('採購清單名稱比對', () => {
  it('正規化：去前後空白（含全形空白）、全形轉半形、英文不分大小寫', () => {
    expect(normalizeItemName('　衛生紙 ')).toBe('衛生紙');
    expect(normalizeItemName('ＡＡ　電池')).toBe('aa 電池');
    expect(normalizeItemName('aa   電池')).toBe('aa 電池');
  });

  it('同名才算：前後空白、全半形不同仍連到物品；部分相同不自動連', () => {
    expect(exactItemMatch(items, ' 衛生紙　')?.id).toBe('tp');
    expect(exactItemMatch(items, 'ａａ 電池')?.id).toBe('aa');
    expect(exactItemMatch(items, '紙')).toBeNull();
    expect(exactItemMatch(items, '衛生紙巾')).toBeNull();
    expect(exactItemMatch(items, '   ')).toBeNull();
  });

  it('同名物品不只一個時不自動連，交給建議清單', () => {
    expect(exactItemMatch([...items, { id: 'tp3', name: '衛生紙 ', baseUnit: '串' }], '衛生紙')).toBeNull();
  });

  it('加入：同名帶 itemId、物品名與基本單位；不同名維持自由文字', () => {
    expect(resolveShoppingInput(items, [], ' 衛生紙 ')).toEqual({ kind: 'add', itemId: 'tp', name: '衛生紙', unit: '包' });
    expect(resolveShoppingInput(items, [], 'ＡＡ電池')).toEqual({ kind: 'add', itemId: null, name: 'ＡＡ電池', unit: '個' });
    expect(resolveShoppingInput(items, [], ' 雞蛋 ')).toEqual({ kind: 'add', itemId: null, name: '雞蛋', unit: '個' });
    expect(resolveShoppingInput(items, [], '  ')).toBeNull();
  });

  it('清單上已有同一物品或同名項目時視為重複', () => {
    expect(resolveShoppingInput(items, [{ itemId: 'tp', name: '衛生紙' }], '衛生紙')).toEqual({ kind: 'duplicate', name: '衛生紙' });
    expect(resolveShoppingInput(items, [{ itemId: null, name: '衛生紙' }], '衛生紙')).toEqual({ kind: 'duplicate', name: '衛生紙' });
    expect(resolveShoppingInput(items, [{ itemId: null, name: '雞蛋' }], '　雞蛋')).toEqual({ kind: 'duplicate', name: '雞蛋' });
  });

  it('輸入「衛生紙」加入 → 連到物品，完成採購後入庫', () => {
    const m = emptyMaterialized();
    let seq = 0;
    let t = 1_763_000_000_000;
    const clock = new HlcClock('d', undefined, () => (t += 10));
    const s = (): SyncState => ({ entities: m.entities });
    const run = <T extends Mutation | string>(mu: T): Exclude<T, string> => {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'mom' } as Op));
      return mu as Exclude<T, string>;
    };
    run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: null } as never));

    const r = resolveShoppingInput(itemViews(s()), shoppingViews(s(), () => '家人'), '衛生紙 ');
    if (!r || r.kind !== 'add') throw new Error('應可加入');
    run(mutations.addShopping({ itemId: r.itemId, name: r.name, quantity: 1, unit: r.unit }));
    const [row] = shoppingViews(s(), () => '家人');
    expect(row.itemId).toBe(itemViews(s())[0].id);
    expect(row.unit).toBe('包');

    run(mutations.purchase(s(), { date: '2026-11-17', store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 199,
      lines: [{ itemId: row.itemId, freeText: null, quantity: 2, unit: row.unit, shoppingListItemId: row.id }] } as never));
    expect(itemViews(s())[0].stock).toBe(2);
    expect(shoppingViews(s(), () => '家人')).toHaveLength(0);
  });
});
