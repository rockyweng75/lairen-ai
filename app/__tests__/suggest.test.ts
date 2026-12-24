import { addDays, applyOp, emptyMaterialized, HlcClock, maskSuggestions, muteKind, planSuggestionPushes, DEFAULT_SUGGEST_PREFS, EMPTY_SUGGEST_MEMORY, markHandled, todayTaipei, visibleSuggestions, type Op, type PlannedPush } from '@home/shared';
import { itemViews } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { maskPush, type LockKey } from '../src/data/moduleLock';
import { suggestionsFor, warrantyFacts } from '../src/data/suggest';
import { runSuggestAction } from '../src/data/suggestActions';
import type { SyncState } from '../src/data/sync';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});

function device() {
  const m = emptyMaterialized();
  let seq = 0;
  let t = 1_763_000_000_000;
  const clock = new HlcClock('d', undefined, () => (t += 10));
  return {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
}
const now = Date.now();
const today = todayTaipei(new Date(now));
const dad = { id: 'dad', role: 'Member' as const };
const mom = { id: 'mom', role: 'Admin' as const };

const MODULES = ['inventory', 'ledger', 'plans'];
function home() {
  const d = device();
  d.run({ label: '模組', ops: MODULES.map((k) => ({ entity: 'module', entityId: k, kind: 'create', fields: { key: k, isEnabled: true } })) } as Mutation);
  d.run(mutations.createConsumable({ name: '牛奶', baseUnit: '瓶', conversions: [], safetyStock: 2, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 1, unit: '瓶', expiryDate: null, locationId: null } }));
  d.run(mutations.createConsumable({ name: '優格', baseUnit: '杯', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '杯', expiryDate: addDays(today, 2), locationId: null } }));
  return d;
}
const sugs = (d: ReturnType<typeof device>, me: { id: string; role: 'Admin' | 'Member' } = dad) => suggestionsFor(d.s, me, now);

describe('主動提醒 App 端（#109）', () => {
  it('低庫存 → 建議加入採購 → 一鍵加入後消失 → 復原後回來', () => {
    const d = home();
    const low = sugs(d).find((s) => s.kind === 'stock')!;
    expect(low).toMatchObject({ title: '牛奶不足', actions: [{ type: 'addShopping', label: '加入採購' }] });
    const r = runSuggestAction(d.s, low, low.actions[0], 'dad', today, (m) => d.run(m));
    expect(r).toMatchObject({ kind: 'write', message: '已把「牛奶」加入採購清單' });
    expect(sugs(d).some((s) => s.kind === 'stock')).toBe(false);
    if (typeof r !== 'string' && r.kind === 'write') d.run(r.undo);
    expect(sugs(d).some((s) => s.kind === 'stock')).toBe(true);
  });

  it('到期：標記用掉、丟棄皆走 mutations 且可復原', () => {
    const d = home();
    const exp = sugs(d).find((s) => s.kind === 'expiry')!;
    expect(exp.actions.map((a) => a.label)).toEqual(['標記用掉', '丟棄']);
    const r = runSuggestAction(d.s, exp, exp.actions[1], 'dad', today, (m) => d.run(m));
    expect(r).toMatchObject({ kind: 'write', message: '已丟棄「優格」' });
    expect(itemViews(d.s).find((i) => i.name === '優格')!.stock).toBe(0);
    if (typeof r !== 'string' && r.kind === 'write') d.run(r.undo);
    expect(itemViews(d.s).find((i) => i.name === '優格')!.stock).toBe(2);
  });

  it('待辦只給負責人；預算查看明細；保固快到期', () => {
    const d = home();
    d.run(mutations.savePlan(null, { kind: 'Todo', title: '繳電費', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'None', remind: 'None', assignees: ['mom'] }));
    d.run(mutations.setBudgets(today.slice(0, 7), { dining: 1000 }));
    d.run(mutations.addEntry({ type: 'Expense', amount: 900, date: today, category: 'dining', paymentMethod: 'Cash', note: '', source: 'Manual', sourceRefId: null }, null));
    const a = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: addDays(today, 20) }));
    expect(sugs(d, dad).some((s) => s.title === '繳電費')).toBe(false);
    expect(sugs(d, mom).find((s) => s.title === '繳電費')!.actions[0].type).toBe('completeTodo');
    expect(sugs(d, mom).find((s) => s.kind === 'budget')!.actions[0]).toMatchObject({ label: '查看明細', href: '/ledger/budget' });
    expect(warrantyFacts(d.s, today)[0]).toMatchObject({ source: `wty:${a.assetId}`, kind: 'care', href: `/asset/${a.itemId}` });
    // 保固通知與保固建議同一個來源，只留一張（第十九輪）
    expect(sugs(d).filter((s) => s.source === `wty:${a.assetId}`).map((s) => s.kind)).toEqual(['care']);
  });

  it('不要再提醒這類、處理後隱藏', () => {
    const d = home();
    const all = sugs(d);
    expect(visibleSuggestions(all, muteKind(DEFAULT_SUGGEST_PREFS, 'stock'), EMPTY_SUGGEST_MEMORY, now).some((s) => s.kind === 'stock')).toBe(false);
    const exp = all.find((s) => s.kind === 'expiry')!;
    expect(visibleSuggestions(all, DEFAULT_SUGGEST_PREFS, markHandled(EMPTY_SUGGEST_MEMORY, exp.key, today), now).some((s) => s.key === exp.key)).toBe(false);
  });

  it('上鎖遮蔽：畫面只算數量；推播文字改成通用文字', () => {
    const d = home();
    const all = sugs(d);
    const r = maskSuggestions(all, new Set(['inventory']), true);
    expect(r.shown).toEqual([]);
    expect(r.locked).toEqual([{ module: 'inventory', count: all.length }]);
    const plan = planSuggestionPushes(all, { ...DEFAULT_SUGGEST_PREFS, push: true, pushKinds: ['stock', 'expiry'] }, EMPTY_SUGGEST_MEMORY, now, { me: 'dad' });
    expect(plan.length).toBeGreaterThan(0);
    const moduleOf = (k: string) => (all.find((s) => `sug:${s.key}` === k)?.module ?? null) as LockKey | null;
    const masked = plan.map((p: PlannedPush) => maskPush(p, moduleOf, new Set<LockKey>(['inventory'])));
    expect(masked.every((p) => p.title === '居家倉管有新的提醒' && !p.body.includes('牛奶') && !p.body.includes('優格'))).toBe(true);
  });

  it('停用的模組不給建議', () => {
    const d = home();
    expect(sugs(d).length).toBeGreaterThan(0);
    d.run({ label: '模組', ops: [{ entity: 'module', entityId: 'inventory', kind: 'patch', fields: { isEnabled: false } }] } as Mutation);
    expect(sugs(d)).toEqual([]);
  });
});
