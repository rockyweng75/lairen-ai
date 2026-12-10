import { applyOp, emptyMaterialized, estimatePower, HlcClock, type Op } from '@home/shared';
import { itemViews } from '../src/data/inventory';
import { mutations, type Mutation } from '../src/data/mutations';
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

describe('小工具：設備功率（#65 電費試算）', () => {
  it('寫入功率、驗證範圍、可清除；電費試算讀得到', () => {
    const d = device();
    const a = d.run(mutations.createAsset({ name: '客廳冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    expect(mutations.setAssetPower(a.assetId, 0)).toContain('功率');
    expect(mutations.setAssetPower(a.assetId, 30000)).toContain('功率');
    d.run(mutations.setAssetPower(a.assetId, 1200.4));
    const v = itemViews(d.s).find((i) => i.asset?.id === a.assetId)!;
    expect(v.asset!.powerW).toBe(1200);
    const e = estimatePower([{ id: a.assetId, name: v.name, watts: v.asset!.powerW!, hoursPerDay: 8 }], 7);
    expect(e.totalKwh).toBe(288);
    d.run(mutations.setAssetPower(a.assetId, null));
    expect(itemViews(d.s).find((i) => i.asset?.id === a.assetId)!.asset!.powerW).toBeNull();
  });
});
