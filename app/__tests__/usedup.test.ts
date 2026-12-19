import { addDays, applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { itemViews, type ItemRow } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { candidates, rulesOf } from '../src/data/notifications';
import { liveRows, type SyncState } from '../src/data/sync';
import { usageOf } from '../src/modules/inventory/usage';
import { runNotifyAction } from '../src/features/notifyActions';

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
const today = '2026-11-14';
const item = (d: ReturnType<typeof device>, name: string) => itemViews(d.s).find((i) => i.name === name)!;
const shopping = (d: ReturnType<typeof device>) => liveRows<{ name: string; status: string; quantity: number; unit: string }>(d.s, 'shopping').filter((r) => r.status === 'Pending');

function tissue() {
  const d = device();
  d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [{ unitName: '串', factorToBase: 12 }], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [] }));
  d.run(mutations.transaction(d.s, item(d, '衛生紙') as ItemRow, { type: 'In', quantity: 1, unit: '串', occurredOn: addDays(today, -29) }));
  for (const n of [-26, -23, -20, -17, -14, -11, -8, -5, -2]) d.run(mutations.markUsedUp(d.s, item(d, '衛生紙'), { amount: 'one', date: addDays(today, n) }));
  return d;
}

describe('用完再補登', () => {
  it('一包一包補登：依補登日期推估，並通知「推估」與依據', () => {
    const d = tissue();
    const u = usageOf(d.s, item(d, '衛生紙'), today);
    expect(u).toMatchObject({ state: 'soon', days: 7, reports: 9, stock: 3 });
    const c = candidates(d.s, rulesOf(d.s), today).find((x) => x.key.startsWith('est:'))!;
    expect(c).toMatchObject({ title: '推估：衛生紙約 7 天後用完', body: '依近 9 次用完紀錄推算，實際可能不同・剩 3 包', action: 'addShopping', actionLabel: '加入採購清單' });
    const r = runNotifyAction(d.s, { ...c, read: false, module: 'inventory' }, 'm', (m) => d.run(m), { push: jest.fn() });
    if (typeof r === 'string') throw new Error(r);
    expect(shopping(d)).toMatchObject([{ name: '衛生紙', quantity: 1, unit: '串' }]);
    d.run(r.undo!);
    expect(shopping(d)).toHaveLength(0);
  });

  it('全部用完：歸零、加入採購清單（沿用上次買的數量單位）；復原一起撤銷', () => {
    const d = tissue();
    const m = d.run(mutations.markUsedUp(d.s, item(d, '衛生紙'), { amount: 'all', date: today }));
    expect(item(d, '衛生紙').stock).toBe(0);
    expect(shopping(d)).toMatchObject([{ name: '衛生紙', quantity: 1, unit: '串' }]);
    expect(usageOf(d.s, item(d, '衛生紙'), today)).toMatchObject({ state: 'out', lastUsedOn: today });
    expect(candidates(d.s, rulesOf(d.s), today).find((x) => x.key.startsWith('out:'))).toMatchObject({ title: '衛生紙用完了', body: '11/14 補登・已在採購清單', action: 'openShopping' });
    d.run(mutations.undoTransaction(d.s, m.txId));
    expect(item(d, '衛生紙').stock).toBe(3);
    expect(shopping(d)).toHaveLength(0);
  });

  it('沒有庫存時不能補登；紀錄不足時不推估也不通知', () => {
    const d = device();
    d.run(mutations.createConsumable({ name: '牙膏', baseUnit: '條', conversions: [], safetyStock: null, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '條', expiryDate: null, locationId: null } }));
    d.run(mutations.markUsedUp(d.s, item(d, '牙膏'), { amount: 'one', date: today }));
    expect(usageOf(d.s, item(d, '牙膏'), today)).toMatchObject({ state: 'unknown', need: 1 });
    expect(candidates(d.s, rulesOf(d.s), today).some((x) => x.key.startsWith('est:'))).toBe(false);
    d.run(mutations.markUsedUp(d.s, item(d, '牙膏'), { amount: 'all', date: today }));
    expect(mutations.markUsedUp(d.s, item(d, '牙膏'), { amount: 'one', date: today })).toBe('「牙膏」已經沒有庫存');
  });
});
