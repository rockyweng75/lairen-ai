import { addDays, applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { itemViews, transactionsOf, type ItemRow } from '../src/modules/inventory/data';
import { homeSummary } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import {
  addItemToShopping, applyAmountKey, canMerge, fillExpiries, frequentUsed, LAST_ENTRY_KEY, loadLastEntry, QUICK_MERGE_MS, quickMessage, quickStep,
  recentEntries, sanitizeLastEntry, saveLastEntry, shoppingSuggestions, shouldOfferShopping, type QuickBurst,
} from '../src/modules/inventory/quick';
import { liveRows, type SyncState } from '../src/data/sync';
import type { EntryView } from '../src/modules/ledger/data';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  const log: Op[] = [];
  return {
    log,
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => {
        const op = { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op;
        log.push(op);
        applyOp(m, op);
      });
      return mu as Exclude<T, string>;
    },
  };
}
const item = (d: ReturnType<typeof device>, name: string) => itemViews(d.s).find((i) => i.name === name)!;
const pendingShopping = (d: ReturnType<typeof device>) => liveRows<{ name: string; status: string; itemId: string }>(d.s, 'shopping').filter((r) => r.status === 'Pending');

function milk(opts: { stock?: number; safety?: number | null; expiry?: boolean } = {}) {
  const d = device();
  d.run(mutations.createConsumable({ name: '鮮奶', baseUnit: '瓶', conversions: [], safetyStock: opts.safety ?? null, trackExpiry: opts.expiry ?? true, defaultLocationId: null, tags: [] }));
  const stock = opts.stock ?? 3;
  // 兩批：較早到期的先扣
  if (stock >= 2) {
    d.run(mutations.transaction(d.s, item(d, '鮮奶'), { type: 'In', quantity: 1, unit: '瓶', expiryDate: '2026-12-01' }));
    d.run(mutations.transaction(d.s, item(d, '鮮奶'), { type: 'In', quantity: stock - 1, unit: '瓶', expiryDate: '2026-11-28' }));
  } else if (stock === 1) d.run(mutations.transaction(d.s, item(d, '鮮奶'), { type: 'In', quantity: 1, unit: '瓶', expiryDate: '2026-12-01' }));
  return d;
}

describe('一步用掉：連按合併', () => {
  it('3 秒內連按合併成同一筆異動（同一 operationId），FEFO 扣最早到期，一次復原全部', () => {
    const d = milk({ stock: 3 });
    let burst: QuickBurst | null = null;
    const t0 = 1_000_000;
    const r1 = quickStep(d.s, item(d, '鮮奶'), 'use', burst, t0);
    if (typeof r1 === 'string') throw new Error(r1);
    d.run(r1.mutation);
    burst = r1.burst;
    const r2 = quickStep(d.s, item(d, '鮮奶'), 'use', burst, t0 + 1200);
    if (typeof r2 === 'string') throw new Error(r2);
    d.run(r2.mutation);
    expect(r2.burst.operationId).toBe(r1.burst.operationId);
    expect(r2.count).toBe(2);
    expect(r2.stockAfter).toBe(1);
    expect(quickMessage(item(d, '鮮奶'), r2)).toBe('已用掉 2 瓶鮮奶，剩 1 瓶');
    // 紀錄上只剩一筆「用掉 2 瓶」
    const uses = transactionsOf(d.s, item(d, '鮮奶').id).filter((x) => x.type === 'Use');
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatchObject({ inputQuantity: 2, operationId: r1.burst.operationId });
    // 扣的是 11/28 那批（最早到期），12/01 那批不動
    const live = liveRows<{ batchId: string; quantityBase: number; type: string }>(d.s, 'transaction').filter((x) => x.type === 'Use');
    const batches = liveRows<{ id: string; expiryDate: string }>(d.s, 'batch');
    expect(live.every((x) => batches.find((b) => b.id === x.batchId)!.expiryDate === '2026-11-28')).toBe(true);
    expect(item(d, '鮮奶').stock).toBe(1);
    // 復原（undoTransaction 以 operationId 一起撤銷）
    d.run(mutations.undoTransaction(d.s, r2.mutation.txId));
    expect(item(d, '鮮奶').stock).toBe(3);
  });

  it('超過 3 秒、換方向或換物品就開新的一筆', () => {
    const d = milk({ stock: 3 });
    const r1 = quickStep(d.s, item(d, '鮮奶'), 'use', null, 0);
    if (typeof r1 === 'string') throw new Error(r1);
    d.run(r1.mutation);
    expect(canMerge(d.s, item(d, '鮮奶'), 'use', r1.burst, QUICK_MERGE_MS)).toBe(true);
    expect(canMerge(d.s, item(d, '鮮奶'), 'use', r1.burst, QUICK_MERGE_MS + 1)).toBe(false);
    expect(canMerge(d.s, item(d, '鮮奶'), 'in', r1.burst, 100)).toBe(false);
    expect(canMerge(d.s, { id: 'other' }, 'use', r1.burst, 100)).toBe(false);
    const r2 = quickStep(d.s, item(d, '鮮奶'), 'use', r1.burst, QUICK_MERGE_MS + 1);
    if (typeof r2 === 'string') throw new Error(r2);
    expect(r2.burst.operationId).not.toBe(r1.burst.operationId);
    expect(r2.count).toBe(1);
  });

  it('上一筆被復原後再按，不會合併到已撤銷的紀錄', () => {
    const d = milk({ stock: 3 });
    const r1 = quickStep(d.s, item(d, '鮮奶'), 'use', null, 0);
    if (typeof r1 === 'string') throw new Error(r1);
    d.run(r1.mutation);
    d.run(mutations.undoTransaction(d.s, r1.mutation.txId));
    expect(canMerge(d.s, item(d, '鮮奶'), 'use', r1.burst, 500)).toBe(false);
  });

  it('「＋」入庫 1 個不填效期（列入效期待補），連按合併成同一批', () => {
    const d = milk({ stock: 1 });
    const r1 = quickStep(d.s, item(d, '鮮奶'), 'in', null, 0);
    if (typeof r1 === 'string') throw new Error(r1);
    d.run(r1.mutation);
    const r2 = quickStep(d.s, item(d, '鮮奶'), 'in', r1.burst, 1000);
    if (typeof r2 === 'string') throw new Error(r2);
    d.run(r2.mutation);
    expect(quickMessage(item(d, '鮮奶'), r2)).toBe('已入庫 2 瓶鮮奶，共 3 瓶');
    const missing = homeSummary(d.s).expiryMissing;
    expect(missing).toHaveLength(1);
    expect(missing[0].batch.remaining).toBe(2);
    d.run(mutations.undoTransaction(d.s, r2.mutation.txId));
    expect(item(d, '鮮奶').stock).toBe(1);
    expect(homeSummary(d.s).expiryMissing).toHaveLength(0);
  });

  it('沒有庫存不能用掉；連按超過庫存時擋下；設備不能用', () => {
    const d = milk({ stock: 1 });
    const r1 = quickStep(d.s, item(d, '鮮奶'), 'use', null, 0);
    if (typeof r1 === 'string') throw new Error(r1);
    d.run(r1.mutation);
    expect(quickStep(d.s, item(d, '鮮奶'), 'use', r1.burst, 500)).toBe('「鮮奶」只剩 1 瓶');
    expect(quickStep(d.s, item(d, '鮮奶'), 'use', null, 5000)).toBe('「鮮奶」已經沒有庫存');
    const a = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    expect(quickStep(d.s, item(d, '冷氣') as ItemRow, 'use', null, 0)).toBe('設備不能用掉或入庫');
    expect(a.itemId).toBeTruthy();
  });
});

describe('用到 0 的提示條件', () => {
  it('用到 0、清單上沒有 → 提示加進採購清單；點了直接寫入、可復原', () => {
    const d = milk({ stock: 1 });
    const r = quickStep(d.s, item(d, '鮮奶'), 'use', null, 0);
    if (typeof r === 'string') throw new Error(r);
    expect(r.offerShopping).toBe(true);
    expect(quickMessage(item(d, '鮮奶'), r)).toBe('已用掉 1 瓶鮮奶，用完了');
    d.run(r.mutation);
    const add = addItemToShopping(d.s, item(d, '鮮奶'));
    if (typeof add === 'string') throw new Error(add);
    d.run(add);
    expect(pendingShopping(d)).toMatchObject([{ name: '鮮奶' }]);
    // 再加一次：已在清單
    expect(addItemToShopping(d.s, item(d, '鮮奶'))).toBe('「鮮奶」已在採購清單');
    d.run(mutations.deleteShopping(add.id));
    expect(pendingShopping(d)).toHaveLength(0);
  });

  it('還有剩、已在清單、或低於安全存量已自動加入 → 不提示', () => {
    const d = milk({ stock: 3 });
    const r = quickStep(d.s, item(d, '鮮奶'), 'use', null, 0);
    if (typeof r === 'string') throw new Error(r);
    expect(r.offerShopping).toBe(false);
    const auto = milk({ stock: 1, safety: 2 });
    const r2 = quickStep(auto.s, item(auto, '鮮奶'), 'use', null, 0);
    if (typeof r2 === 'string') throw new Error(r2);
    expect(r2.mutation.ops.some((o) => o.entity === 'shopping')).toBe(true);
    expect(r2.offerShopping).toBe(false);
    const listed = milk({ stock: 1 });
    listed.run(mutations.addShopping({ itemId: item(listed, '鮮奶').id, name: '鮮奶', quantity: 1, unit: '瓶' }));
    expect(shouldOfferShopping(listed.s, item(listed, '鮮奶'), 0)).toBe(false);
    expect(shouldOfferShopping(listed.s, { id: 'x' }, 0)).toBe(true);
    expect(shouldOfferShopping(listed.s, { id: 'x' }, 0.5)).toBe(false);
  });

  it('加採購沿用上次買進的數量與單位', () => {
    const d = device();
    d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] }));
    d.run(mutations.transaction(d.s, item(d, '衛生紙'), { type: 'In', quantity: 1, unit: '串' }));
    const m = addItemToShopping(d.s, item(d, '衛生紙'));
    if (typeof m === 'string') throw new Error(m);
    expect(m.ops[0].fields).toMatchObject({ name: '衛生紙', quantity: 1, unit: '串', source: 'Manual', status: 'Pending' });
  });
});

describe('採購建議規則', () => {
  const today = '2026-11-24';
  function store() {
    const d = device();
    const mk = (name: string, safety: number | null) => d.run(mutations.createConsumable({ name, baseUnit: '個', conversions: [], safetyStock: safety, trackExpiry: false, defaultLocationId: null, tags: [] }));
    mk('雞蛋', 10);
    mk('醬油', null);
    mk('米', null);
    mk('牙膏', null);
    const buy = (date: string, names: string[]) => d.run(mutations.purchase(d.s, { date, store: '全聯', paymentMethod: 'Cash', ownerUserId: null, total: 100, lines: names.map((n) => ({ itemId: item(d, n).id, freeText: null, quantity: 1, unit: '個' })), source: 'Manual' }));
    buy(addDays(today, -50), ['醬油', '米', '雞蛋']);
    buy(addDays(today, -10), ['醬油', '米']);
    buy(addDays(today, -80), ['牙膏']);
    buy(addDays(today, -5), ['牙膏']);
    return d;
  }
  it('快用完（低於安全存量）排前面、常買（近 60 天 ≥ 2 次）在後；不在清單上的才列', () => {
    const d = store();
    const s = shoppingSuggestions(d.s, today);
    expect(s.map((x) => x.label)).toEqual(['快用完：雞蛋', '常買：米', '常買：醬油']);
    d.run(mutations.addShopping({ itemId: item(d, '米').id, name: '米', quantity: 1, unit: '個' }));
    expect(shoppingSuggestions(d.s, today).map((x) => x.item.name)).toEqual(['雞蛋', '醬油']);
  });
  it('同一次採購買兩次只算一次；60 天前的不算；最多 8 個', () => {
    const d = store();
    // 牙膏：-80 天不算，只剩 -5 天一次 → 不是常買
    expect(shoppingSuggestions(d.s, today).some((x) => x.item.name === '牙膏')).toBe(false);
    expect(shoppingSuggestions(d.s, today, 1)).toHaveLength(1);
    for (let i = 0; i < 10; i++) d.run(mutations.createConsumable({ name: `低${i}`, baseUnit: '個', conversions: [], safetyStock: 1, trackExpiry: false, defaultLocationId: null, tags: [] }));
    expect(shoppingSuggestions(d.s, today)).toHaveLength(8);
  });
});

describe('一次補效期', () => {
  it('同一個 Mutation、同一個 operationId 寫入多筆；復原一次還原全部（含開啟的效期追蹤）', () => {
    const d = device();
    for (const [name, track] of [['白米', true], ['雞蛋', true], ['奶油', false]] as const) {
      d.run(mutations.createConsumable({ name, baseUnit: '個', conversions: [], safetyStock: null, trackExpiry: track, defaultLocationId: null, tags: [] }));
      d.run(mutations.transaction(d.s, item(d, name), { type: 'In', quantity: 1, unit: '個' }));
    }
    const batches = liveRows<{ id: string; itemId: string }>(d.s, 'batch');
    const byName = (n: string) => batches.find((b) => b.itemId === item(d, n).id)!.id;
    expect(homeSummary(d.s).expiryMissing).toHaveLength(2);
    const m = fillExpiries(d.s, [{ batchId: byName('白米'), date: '2026-12-01' }, { batchId: byName('雞蛋'), date: '2026-11-27' }, { batchId: byName('奶油'), date: '2026-12-08' }]);
    if (typeof m === 'string') throw new Error(m);
    const before = d.log.length;
    d.run(m);
    const written = d.log.slice(before);
    expect(written.every((o) => o.entity !== 'batch' || (o.fields as { expiryOperationId: string }).expiryOperationId === m.operationId)).toBe(true);
    expect(homeSummary(d.s).expiryMissing).toHaveLength(0);
    expect(item(d, '奶油').trackExpiry).toBe(true);
    d.run(m.revert);
    expect(homeSummary(d.s).expiryMissing).toHaveLength(2);
    expect(item(d, '奶油').trackExpiry).toBe(false);
  });
  it('日期不正確或批次不存在時擋下', () => {
    const d = milk({ stock: 1 });
    const b = liveRows<{ id: string }>(d.s, 'batch')[0].id;
    expect(fillExpiries(d.s, [])).toBe('沒有要補的效期');
    expect(fillExpiries(d.s, [{ batchId: b, date: '2026/12/01' }])).toMatch('正確的日期');
    expect(fillExpiries(d.s, [{ batchId: 'nope', date: '2026-12-01' }])).toMatch('已被刪除');
  });
});

describe('常用品項（今天頁「用掉」）', () => {
  it('近 30 天用掉次數多的排前面，沒庫存的不列', () => {
    const d = device();
    for (const n of ['鮮奶', '雞蛋', '吐司']) {
      d.run(mutations.createConsumable({ name: n, baseUnit: '個', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] }));
      d.run(mutations.transaction(d.s, item(d, n), { type: 'In', quantity: 5, unit: '個' }));
    }
    const today = new Date().toISOString().slice(0, 10);
    const use = (n: string, q = 1) => d.run(mutations.transaction(d.s, item(d, n), { type: 'Use', quantity: q, unit: '個', occurredOn: today }));
    use('雞蛋'); use('雞蛋'); use('鮮奶'); use('吐司', 5);
    expect(frequentUsed(d.s, today).map((i) => i.name)).toEqual(['雞蛋', '鮮奶']);
    expect(frequentUsed(d.s, addDays(today, 40))).toHaveLength(0);
  });
});

describe('快速記帳', () => {
  const e = (over: Partial<EntryView>): EntryView => ({ id: Math.random().toString(), type: 'Expense', amount: 85, date: '2026-11-24', category: 'dining', paymentMethod: 'Cash', note: '早餐', source: 'Manual', sourceRefId: null, ownerUserId: null, createdBy: 'm', createdAt: '2026-11-24T01:00:00Z', operationId: null, ...over });
  it('最近 5 筆：新的在前、相同內容只列一次、待補金額不列', () => {
    const list = recentEntries([
      e({ createdAt: '2026-11-20T00:00:00Z' }),
      e({ createdAt: '2026-11-24T00:00:00Z' }),
      e({ note: '全聯', amount: 1280, category: 'daily', createdAt: '2026-11-23T00:00:00Z' }),
      e({ note: '', amount: 40, category: 'transport', createdAt: '2026-11-22T00:00:00Z' }),
      e({ note: '採購', amount: null, source: 'Purchase', createdAt: '2026-11-24T05:00:00Z' }),
      e({ note: 'a', amount: 1, createdAt: '2026-11-01T00:00:00Z' }),
      e({ note: 'b', amount: 2, createdAt: '2026-11-02T00:00:00Z' }),
      e({ note: 'c', amount: 3, createdAt: '2026-11-03T00:00:00Z' }),
    ]);
    expect(list.map((x) => x.label)).toEqual(['早餐 85', '全聯 1,280', '交通 40', 'c 3', 'b 2']);
    expect(list[1]).toMatchObject({ note: '全聯', amount: 1280, category: 'daily', type: 'Expense' });
  });

  it('記住上次只存在裝置（ui.lastEntry），不產生變更紀錄；讀回時不合法的欄位退回預設', async () => {
    const mem = new Map<string, unknown>();
    const store = { read: async <T,>(k: string) => (mem.get(k) as T) ?? null, write: async (k: string, v: unknown) => void mem.set(k, v) };
    expect(await loadLastEntry(store)).toEqual({ type: 'Expense', category: 'dining', paymentMethod: 'MobilePay', personal: false });
    await saveLastEntry(store, { type: 'Expense', category: 'transport', paymentMethod: 'CreditCard', personal: true });
    expect([...mem.keys()]).toEqual([LAST_ENTRY_KEY]);
    expect(await loadLastEntry(store)).toEqual({ type: 'Expense', category: 'transport', paymentMethod: 'CreditCard', personal: true });
    expect(sanitizeLastEntry({ type: 'Income', category: 'dining', paymentMethod: 'Bitcoin' })).toEqual({ type: 'Income', category: 'salary', paymentMethod: 'MobilePay', personal: false });
    expect(sanitizeLastEntry('garbage')).toEqual({ type: 'Expense', category: 'dining', paymentMethod: 'MobilePay', personal: false });
    // 讀取失敗（例如加密區解不開）也不會壞
    expect(await loadLastEntry({ read: async () => { throw new Error('x'); }, write: async () => undefined })).toMatchObject({ category: 'dining' });
  });

  it('數字鍵：不允許開頭 0、⌫ 刪最後一位、最多 8 位', () => {
    let a = '';
    for (const k of ['0', '8', '5', '⌫', '0', '0']) a = applyAmountKey(a, k);
    expect(a).toBe('800');
    expect(applyAmountKey('12345678', '9')).toBe('12345678');
    expect(applyAmountKey('', '⌫')).toBe('');
    expect(applyAmountKey('1', 'x')).toBe('1');
  });
});
