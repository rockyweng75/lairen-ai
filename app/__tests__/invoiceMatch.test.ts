import { applyOp, emptyMaterialized, HlcClock, type InvoiceParsed, type Op } from '@home/shared';
import { itemViews, type ItemRow } from '../src/modules/inventory/data';
import {
  addAllNew, applyAllSuggestions, applySuggestion, asNewItem, draftLine, lineStatus, matchableItems, matchSummary, recentItemIds, restLedgerOnly, spaceLocationId,
} from '../src/modules/inventory/invoiceMatch';
import { mutations, type Mutation } from '../src/data/mutations';
import { purchaseViews } from '../src/modules/inventory/purchases';
import { findAlias } from '../src/modules/inventory/scan';
import { liveRows, type SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = Date.parse('2026-11-17T02:00:00Z');
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'mom' } as Op));
      return mu as Exclude<T, string>;
    },
    item(name: string) { return itemViews(this.s).find((i) => i.name === name) as ItemRow | undefined; },
  };
}
const SELLER = '22555003';
const invoice = (number: string, lines: Array<{ name: string; quantity: number; unitPrice: number }>): InvoiceParsed =>
  ({ number, date: '2026-11-17', randomCode: '1234', salesAmount: 0, totalAmount: lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0), buyerId: '00000000', sellerId: SELLER, itemCount: lines.length, encoding: 1, lines } as unknown as InvoiceParsed);

const LINES = [
  { name: '舒潔抽取式衛生紙100抽x12包', quantity: 1, unitPrice: 219 },
  { name: '光泉鮮乳936ml', quantity: 2, unitPrice: 95 },
  { name: '義美蛋10入', quantity: 1, unitPrice: 69 },
  { name: '好市多咖啡豆1.13kg', quantity: 1, unitPrice: 70 },
  { name: '購物袋', quantity: 1, unitPrice: 2 },
];

function home() {
  const d = device();
  d.run(mutations.createHousehold({ name: '甜蜜的家', memberId: 'mom', displayName: '媽媽', modules: [], spaces: ['廚房', '儲藏室'], items: ['tissue', 'milk', 'eggs'], devices: {} }));
  return d;
}

describe('登錄發票：建議與整批快捷', () => {
  it('第一次掃到：沒有記住的對應也有建議，但不會自動套用', () => {
    const d = home();
    const items = matchableItems(d.s);
    const lines = LINES.map((l) => draftLine(d.s, SELLER, l, items));
    expect(lines.map(lineStatus)).toEqual(['suggested', 'suggested', 'suggested', 'new', 'new']);
    expect(lines.every((l) => l.itemId === null)).toBe(true);
    expect(lines[0].suggestion).toMatchObject({ name: '衛生紙', perUnit: 12, unit: '包' });
    expect(lines[2].suggestion).toMatchObject({ name: '雞蛋', perUnit: 10 });
    expect(lines[3].suggestion).toMatchObject({ source: 'template', templateKey: 'coffee-beans', itemId: null });
    expect(matchSummary(lines)).toEqual({ matched: 0, suggested: 3, new: 2, ledger: 0 });
  });

  it('全部套用建議 → 新品項都新增 → 其餘只記帳；確認後才寫入並記住對應', () => {
    const d = home();
    const items = matchableItems(d.s);
    let lines = LINES.map((l) => draftLine(d.s, SELLER, l, items));
    lines = applyAllSuggestions(lines);
    expect(matchSummary(lines)).toMatchObject({ matched: 3, suggested: 0, new: 2 });
    // 只把咖啡豆新增成物品，購物袋只記帳
    lines = lines.map((l, i) => (i === 3 ? asNewItem(l) : l));
    expect(lines[3].newItem).toMatchObject({ name: '咖啡豆', baseUnit: '包', trackExpiry: true, defaultSpace: '廚房' });
    lines = restLedgerOnly(lines);
    expect(matchSummary(lines)).toEqual({ matched: 4, suggested: 0, new: 0, ledger: 1 });
    // 還沒按確認：資料沒變
    expect(d.item('咖啡豆')).toBeUndefined();

    const m = d.run(mutations.saveInvoice(d.s, {
      invoice: invoice('AB00000001', LINES), store: '全聯', paymentMethod: 'Cash', ownerUserId: null,
      lines: lines.map((l) => ({ ...l, shoppingListItemId: null, newItem: l.newItem ? { ...l.newItem, defaultLocationId: spaceLocationId(d.s, l.newItem.defaultSpace) } : null })),
    }, () => '家人'));
    const v = itemViews(d.s);
    expect(v.find((i) => i.name === '衛生紙')!.stock).toBe(12);
    expect(v.find((i) => i.name === '鮮奶')!.stock).toBe(2);
    expect(v.find((i) => i.name === '雞蛋')!.stock).toBe(10);
    const coffee = v.find((i) => i.name === '咖啡豆')!;
    expect(coffee).toMatchObject({ stock: 1, trackExpiry: true, templateKey: 'coffee-beans', defaultLocationId: spaceLocationId(d.s, '廚房') });
    expect(purchaseViews(d.s, () => null)[0]).toMatchObject({ stocked: 4, ledgerOnly: 1 });
    // 套用過的對應自動記住；下次同一賣方同一品名直接配對
    expect(findAlias(d.s, SELLER, '光泉鮮乳936ml')).toMatchObject({ unit: '瓶', perUnit: 1 });
    expect(findAlias(d.s, SELLER, '好市多咖啡豆1.13kg')?.itemId).toBe(coffee.id);
    const again = draftLine(d.s, SELLER, LINES[2], matchableItems(d.s));
    expect(again).toMatchObject({ auto: true, itemId: d.item('雞蛋')!.id, perUnit: 10 });
    expect(lineStatus(again)).toBe('matched');

    // 撤銷整筆：一起撤銷新增的物品；復原再還原
    d.run(mutations.undoPurchase(d.s, m.operationId));
    expect(d.item('咖啡豆')).toBeUndefined();
    expect(d.item('衛生紙')).toBeDefined();
    d.run(mutations.restorePurchase(d.s, m.operationId) as Mutation);
    expect(itemViews(d.s).find((i) => i.name === '咖啡豆')?.stock).toBe(1);
  });

  it('新品項都新增成物品：沒有範本的用品名推測', () => {
    const d = home();
    const lines = addAllNew(LINES.map((l) => draftLine(d.s, SELLER, l, matchableItems(d.s))));
    expect(lines[4].newItem).toMatchObject({ name: '購物袋', baseUnit: '個', templateKey: null });
    expect(lines[0].newItem).toBeNull();
  });

  it('套用單一建議；別的賣方記住的品名當別名', () => {
    const d = home();
    const tissue = d.item('衛生紙')!;
    d.run(mutations.saveInvoice(d.s, { invoice: invoice('AB00000002', [{ name: '五月花厚棉柔12包', quantity: 1, unitPrice: 199 }]), store: '家樂福', paymentMethod: 'Cash', ownerUserId: null,
      lines: [{ name: '五月花厚棉柔12包', quantity: 1, unitPrice: 199, itemId: tissue.id, unit: '包', perUnit: 12, remember: true, shoppingListItemId: null }] }, () => ''));
    const items = matchableItems(d.s);
    expect(items.find((i) => i.id === tissue.id)!.aliases).toEqual(['五月花厚棉柔12包']);
    const l = applySuggestion(draftLine(d.s, 'other-seller', { name: '五月花厚棉柔12包', quantity: 2, unitPrice: 199 }, items));
    expect(l).toMatchObject({ itemId: tissue.id, perUnit: 12, remember: true });
  });

  it('同一張發票號碼第二次登錄被擋下（說明誰登錄過）；撤銷後可以重新登錄', () => {
    const d = home();
    const tissue = d.item('衛生紙')!;
    const input = { invoice: invoice('AB00000009', [{ name: '五月花厚棉柔12包', quantity: 1, unitPrice: 199 }]), store: '家樂福', paymentMethod: 'Cash', ownerUserId: null,
      lines: [{ name: '五月花厚棉柔12包', quantity: 1, unitPrice: 199, itemId: tissue.id, unit: '包', perUnit: 12, remember: false, shoppingListItemId: null }] };
    const m = d.run(mutations.saveInvoice(d.s, input, () => '媽媽'));
    const again = mutations.saveInvoice(d.s, input, () => '媽媽');
    expect(typeof again).toBe('string');
    expect(again).toMatch(/^這張發票已在 .+ 由媽媽登錄過$/);
    d.run(mutations.undoCreates(m));
    expect(typeof mutations.saveInvoice(d.s, input, () => '媽媽')).not.toBe('string');
  });

  it('新增物品名稱空白時擋下', () => {
    const d = home();
    const r = mutations.saveInvoice(d.s, { invoice: invoice('AB00000003', [LINES[3]]), store: '', paymentMethod: 'Cash', ownerUserId: null,
      lines: [{ ...LINES[3], itemId: null, unit: '包', perUnit: 1, remember: true, shoppingListItemId: null, newItem: { name: ' ', baseUnit: '包', conversions: [], trackExpiry: false, defaultLocationId: null, tags: [], templateKey: null } }] }, () => '');
    expect(r).toBe('「好市多咖啡豆1.13kg」請輸入物品名稱');
  });

  it('最近買過：依購買日排序', () => {
    const d = home();
    const milk = d.item('鮮奶')!;
    const eggs = d.item('雞蛋')!;
    d.run(mutations.purchase(d.s, { date: '2026-11-01', store: '', paymentMethod: 'Cash', ownerUserId: null, total: null, lines: [{ itemId: milk.id, quantity: 1, unit: '瓶' }] }));
    d.run(mutations.purchase(d.s, { date: '2026-11-10', store: '', paymentMethod: 'Cash', ownerUserId: null, total: null, lines: [{ itemId: eggs.id, quantity: 1, unit: '顆' }] }));
    expect(recentItemIds(d.s)).toEqual([eggs.id, milk.id]);
    void liveRows;
  });
});
