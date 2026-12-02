import { describe, expect, it } from 'vitest';
import { bottomTabs, buildTodayPending, ledgerCard, maskTodayPending, mergeExpiryMissing, pendingBucket, pendingPage, quickActions, type TodayPending } from '../src/today';

const today = '2026-12-04';
const p = (x: Partial<TodayPending> & Pick<TodayPending, 'key' | 'kind'>): TodayPending => ({ source: x.key, module: 'inventory', title: x.key, detail: '', due: null, ...x });

describe('今天頁待處理（#63）', () => {
  it('急迫等級：逾期 > 今天 > 明天 > 七天內 > 之後；停班停課永遠最前面；沒有到期日依類別', () => {
    expect(pendingBucket({ kind: 'bill', due: '2026-12-01' }, today)).toBe(0);
    expect(pendingBucket({ kind: 'bill', due: today }, today)).toBe(1);
    expect(pendingBucket({ kind: 'bill', due: '2026-12-05' }, today)).toBe(2);
    expect(pendingBucket({ kind: 'bill', due: '2026-12-10' }, today)).toBe(3);
    expect(pendingBucket({ kind: 'bill', due: '2026-12-30' }, today)).toBe(4);
    expect(pendingBucket({ kind: 'suspension', due: null }, today)).toBe(-1);
    expect(pendingBucket({ kind: 'stockIssue', due: null }, today)).toBe(1);
    expect(pendingBucket({ kind: 'missingDoc', due: null }, today)).toBe(4);
  });

  it('跨模組依急迫排序：同等級依類別（帳單在待辦前）', () => {
    const list = buildTodayPending([
      p({ key: 'doc', kind: 'missingDoc' }),
      p({ key: 'todo', kind: 'todo', module: 'plans', due: today }),
      p({ key: 'bill', kind: 'bill', module: 'ledger', due: today }),
      p({ key: 'exp', kind: 'expiring', due: '2026-12-02' }),
      p({ key: 'sus', kind: 'suspension', module: 'life' }),
    ], { today });
    expect(list.map((x) => x.key)).toEqual(['sus', 'exp', 'bill', 'todo', 'doc']);
  });

  it('同一個來源只留最急的一筆；已顯示成建議卡的來源不重複列出', () => {
    const list = buildTodayPending([
      p({ key: 'low:milk', source: 'item:milk', kind: 'low' }),
      p({ key: 'restock:milk', source: 'item:milk', kind: 'restock', due: today }),
      p({ key: 'exp:b1', source: 'batch:b1', kind: 'expiring', due: '2026-12-06' }),
      p({ key: 'bill:x', source: 'bill:x:2026-12', kind: 'bill', module: 'ledger', due: today }),
    ], { today, suggested: ['batch:b1'] });
    expect(list.map((x) => x.key)).toEqual(['bill:x', 'restock:milk']);
  });

  it('效期待補 2 筆以上合併成「N 件效期待補・一次補」；1 筆照舊', () => {
    const one = mergeExpiryMissing([p({ key: 'm1', kind: 'expiryMissing', title: '白米' })]);
    expect(one).toHaveLength(1);
    expect(one[0].action).toBeUndefined();
    const list = buildTodayPending([
      p({ key: 'm1', source: 'batch:1', kind: 'expiryMissing', title: '白米' }),
      p({ key: 'm2', source: 'batch:2', kind: 'expiryMissing', title: '鮮奶' }),
      p({ key: 'm3', source: 'batch:3', kind: 'expiryMissing', title: '雞蛋' }),
      p({ key: 'm4', source: 'batch:4', kind: 'expiryMissing', title: '鮮奶' }),
      p({ key: 'low', source: 'item:x', kind: 'low' }),
    ], { today });
    expect(list).toHaveLength(2);
    const merged = list.find((x) => x.kind === 'expiryMissing')!;
    expect(merged).toMatchObject({ title: '4 件效期待補', detail: '白米、鮮奶、雞蛋', action: '一次補' });
    expect(merged.members).toHaveLength(4);
  });

  it('最多 5 筆＋「全部」，展開後全部列出', () => {
    const list = Array.from({ length: 7 }, (_, i) => i);
    expect(pendingPage(list, false)).toEqual({ shown: [0, 1, 2, 3, 4], more: 2 });
    expect(pendingPage(list, true)).toEqual({ shown: list, more: 0 });
    expect(pendingPage([1, 2], false)).toEqual({ shown: [1, 2], more: 0 });
  });

  it('上鎖模組不列內容只算筆數（合併的效期待補算件數）', () => {
    const list = buildTodayPending([
      p({ key: 'bill', kind: 'bill', module: 'ledger', due: today }),
      p({ key: 'amt', kind: 'pendingAmount', module: 'ledger' }),
      p({ key: 'm1', source: 'b1', kind: 'expiryMissing' }),
      p({ key: 'm2', source: 'b2', kind: 'expiryMissing' }),
      p({ key: 'sus', kind: 'suspension', module: 'life' }),
    ], { today });
    const m = maskTodayPending(list, new Set(['ledger', 'inventory']));
    expect(m.shown.map((x) => x.key)).toEqual(['sus']);
    expect(m.locked).toEqual(expect.arrayContaining([{ module: 'ledger', count: 2 }, { module: 'inventory', count: 2 }]));
  });
});

describe('快速動作補位（#63）', () => {
  const on = (keys: string[]) => (m: string) => keys.includes(m);
  it('全部開啟：用掉、記帳、加採購、掃描', () => {
    expect(quickActions(on(['inventory', 'ledger', 'plans', 'vehicle']))).toEqual(['use', 'entry', 'shopping', 'scan']);
  });
  it('沒開（或上鎖）家計簿 → 由「入庫」補位', () => {
    expect(quickActions(on(['inventory', 'plans']))).toEqual(['use', 'shopping', 'scan', 'stockIn']);
  });
  it('沒開倉管 → 記帳、加待辦、記保養', () => {
    expect(quickActions(on(['ledger', 'plans', 'vehicle']))).toEqual(['entry', 'todo', 'logService']);
  });
});

describe('家計簿摘要卡不含他人個人帳（#63）', () => {
  const e = (amount: number, ownerUserId: string | null, category = 'food', date = '2026-12-02', type = 'Expense') => ({ type, amount, date, category, ownerUserId });
  it('本月支出＝共用＋自己的個人帳；別人的個人帳排除；預算只算共用帳', () => {
    const c = ledgerCard([e(1000, null), e(500, 'me'), e(9999, 'other'), e(300, null, 'food', '2026-11-30'), e(200, null, 'salary', '2026-12-01', 'Income'), e(100, null, 'fun')], 'me', '2026-12', { food: 4000 });
    expect(c.expense).toBe(1600);
    expect(c).toMatchObject({ budget: 4000, remaining: 3000, remainingPct: 75 });
  });
  it('沒有預算時只有支出', () => {
    expect(ledgerCard([e(1, null)], null, '2026-12', {})).toEqual({ expense: 1, budget: null, remaining: null, remainingPct: null });
  });
});

describe('底部分頁補位（#63）', () => {
  it('全部開啟：今天、物品、採購、家計簿', () => {
    expect(bottomTabs(['inventory', 'ledger', 'plans', 'vehicle', 'life'])).toEqual(['home', 'items', 'shopping', 'ledger']);
  });
  it('沒開家計簿 → 家庭計劃補位；再沒開家庭計劃 → 車輛 → 生活資訊', () => {
    expect(bottomTabs(['inventory', 'plans', 'vehicle'])).toEqual(['home', 'items', 'shopping', 'plans']);
    expect(bottomTabs(['inventory', 'vehicle', 'life'])).toEqual(['home', 'items', 'shopping', 'vehicle']);
    expect(bottomTabs(['inventory', 'life'])).toEqual(['home', 'items', 'shopping', 'life']);
  });
  it('沒開倉管 → 物品與採購由其他模組補位', () => {
    expect(bottomTabs(['ledger', 'plans', 'life'])).toEqual(['home', 'ledger', 'plans', 'life']);
    expect(bottomTabs([])).toEqual(['home']);
  });
});
