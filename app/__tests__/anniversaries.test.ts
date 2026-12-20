import { applyOp, emptyMaterialized, HlcClock, type Op } from '@home/shared';
import { anniversaryDays, anniversaryViews } from '../src/modules/plans/anniversaries';
import { entryViews, shoppingViews } from '../src/modules/ledger/data';
import { mutations, type Mutation } from '../src/data/mutations';
import { myNotifications, myUpcomingReminders } from '../src/data/notifications';
import { suggestionsFor } from '../src/data/suggest';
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
const mom = { id: 'mom', role: 'Admin' as const };
const base = { kind: 'Birthday' as const, lunar: false, remindDays: [7, 0] };

function home() {
  const d = device();
  d.run({ label: '家', ops: [
    ...['inventory', 'ledger', 'plans'].map((k) => ({ entity: 'module', entityId: k, kind: 'create', fields: { key: k, isEnabled: true } })),
    { entity: 'member', entityId: 'mom', kind: 'create', fields: { displayName: '媽媽', role: 'Admin' } },
  ] } as Mutation);
  return d;
}

describe('紀念日（#80 ③）', () => {
  it('新增農曆生日 → 清單依下一次日期排序、顯示幾歲；月曆標示', () => {
    const d = home();
    d.run(mutations.saveAnniversary(null, { ...base, name: '結婚紀念日', kind: 'Wedding', month: 12, day: 24, year: 2011, giftBudget: 3000 }, 2026));
    d.run(mutations.saveAnniversary(null, { ...base, name: '奶奶生日', lunar: true, month: 10, day: 22, year: 1946 }, 2026));
    const list = anniversaryViews(d.s, '2026-11-20');
    expect(list.map((a) => [a.name, a.next?.date, a.next?.nth])).toEqual([['奶奶生日', '2026-11-30', 80], ['結婚紀念日', '2026-12-24', 15]]);
    expect(anniversaryDays(d.s, '2026-11-01', '2026-12-31').map((x) => x.date)).toEqual(['2026-11-30', '2026-12-24']);
  });

  it('驗證與軟刪除', () => {
    const d = home();
    expect(mutations.saveAnniversary(null, { ...base, name: '', month: 1, day: 1 }, 2026)).toBe('請輸入名稱');
    expect(mutations.saveAnniversary(null, { ...base, name: 'x', month: 2, day: 30 }, 2026)).toBe('日期不正確');
    const m = d.run(mutations.saveAnniversary(null, { ...base, name: '妹妹生日', month: 1, day: 8 }, 2026));
    d.run(mutations.deleteAnniversary(m.ids!.id));
    expect(anniversaryViews(d.s, '2026-12-01')).toHaveLength(0);
    d.run(mutations.restoreAnniversary(m.ids!.id));
    expect(anniversaryViews(d.s, '2026-12-01')).toHaveLength(1);
  });

  it('提醒：提前 7 天與當天出現在通知中心並預排推播；建議卡「紀念日快到」只留一張', () => {
    const d = home();
    d.run(mutations.saveAnniversary(null, { ...base, name: '奶奶生日', month: 12, day: 8, year: 1946, giftBudget: 2000 }, 2026));
    const at8 = Date.parse('2026-12-01T08:00:00+08:00');
    const keys = myNotifications(d.s, mom, '2026-12-01', new Date(at8 + 60000).toISOString()).map((n) => n.key);
    expect(keys.some((k) => k.startsWith('anniv:') && k.endsWith(':2026-12-08:7'))).toBe(true);
    expect(myUpcomingReminders(d.s, mom, at8 - 3600000).some((r) => r.key.endsWith(':2026-12-08:7'))).toBe(true);
    const sg = suggestionsFor(d.s, mom, at8 + 60000).filter((x) => x.source.startsWith('anniv:'));
    expect(sg).toHaveLength(1);
    expect(sg[0].title).toBe('奶奶生日還有 7 天');
    // 8 天前還不建議
    expect(suggestionsFor(d.s, mom, Date.parse('2026-11-30T09:00:00+08:00')).some((x) => x.source.startsWith('anniv:'))).toBe(false);
  });

  it('加採購（確認後才寫入，已在清單的略過，可復原）與記帳（帶入禮物預算）', () => {
    const d = home();
    const a = { id: 'a1', name: '奶奶生日' };
    d.run(mutations.addShopping({ itemId: null, name: '蛋糕', quantity: 1, unit: '個' }));
    const m = d.run(mutations.anniversaryShopping(d.s, a, ['蛋糕', '禮物', '卡片']));
    expect(m.ops).toHaveLength(2);
    expect(shoppingViews(d.s, () => '').map((r) => r.name).sort()).toEqual(['卡片', '禮物', '蛋糕'].sort());
    d.run(m.undo);
    expect(shoppingViews(d.s, () => '').map((r) => r.name)).toEqual(['蛋糕']);
    expect(mutations.anniversaryShopping(d.s, a, ['蛋糕'])).toBe('都已在採購清單上');

    const e = d.run(mutations.anniversaryEntry(a, { amount: 2000, date: '2026-12-01', note: '', paymentMethod: 'Cash' }));
    expect(entryViews(d.s, null, () => null).find((x) => x.id === e.ids!.id)).toMatchObject({ amount: 2000, note: '奶奶生日禮物', sourceRefId: 'a1', type: 'Expense' });
  });
});
