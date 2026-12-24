import { addDays, applyOp, emptyMaterialized, HlcClock, todayTaipei, type Op } from '@home/shared';
import { candidates, myNotifications, rulesOf, statesOf } from '../src/data/notifications';
import { itemViews } from '../src/modules/inventory/data';
import { mutations, type Mutation } from '../src/data/mutations';
import type { SyncState } from '../src/data/sync';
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
  const d = {
    get s(): SyncState { return { entities: m.entities }; },
    run<T extends Mutation | string>(mu: T): Exclude<T, string> {
      if (typeof mu === 'string') throw new Error(mu);
      (mu as Mutation).ops.forEach((o, i) => applyOp(m, { ...o, id: `d-${seq + 1}-${i}`, device: 'd', seq: ++seq, hlc: clock.tick(), author: 'm' } as Op));
      return mu as Exclude<T, string>;
    },
  };
  return d;
}
const today = todayTaipei();
const now = new Date().toISOString();
const dad = { id: 'dad', role: 'Member' as const };
const mom = { id: 'mom', role: 'Admin' as const };

function home() {
  const d = device();
  d.run(mutations.createConsumable({ name: '牛奶', baseUnit: '瓶', conversions: [], safetyStock: null, trackExpiry: true, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '瓶', expiryDate: addDays(today, 2), locationId: null } }));
  d.run(mutations.createConsumable({ name: '衛生紙', baseUnit: '包', conversions: [], safetyStock: 6, trackExpiry: false, defaultLocationId: null, tags: [], initial: { quantity: 2, unit: '包', expiryDate: null, locationId: null } }));
  d.run(mutations.savePlan(null, { kind: 'Todo', title: '繳電費', startDate: today, endDate: null, allDay: true, startTime: null, repeat: 'Monthly', remind: 'None', assignees: ['mom'] }));
  d.run(mutations.setBudgets(today.slice(0, 7), { dining: 1000 }));
  d.run(mutations.addEntry({ type: 'Expense', amount: 900, date: today, category: 'dining', paymentMethod: 'Cash', note: '', source: 'Manual', sourceRefId: null }, null));
  return d;
}

describe('通知中心', () => {
  it('由資料推導：到期、庫存不足、待辦、預算', () => {
    const d = home();
    const keys = candidates(d.s, rulesOf(d.s), today).map((c) => `${c.category}:${c.title}`);
    expect(keys).toEqual(expect.arrayContaining(['Expiry:牛奶2 天後到期', 'Stock:衛生紙不足', 'Todo:繳電費', 'Budget:餐飲已用 90%']));
  });

  it('對象：待辦只給負責人、預算只給管理者；管理者改規則後立即生效', () => {
    const d = home();
    const titles = (me: { id: string; role: 'Admin' | 'Member' }) => myNotifications(d.s, me, today, now).map((n) => n.title);
    expect(titles(dad)).not.toContain('繳電費');
    expect(titles(dad)).not.toContain('餐飲已用 90%');
    expect(titles(mom)).toEqual(expect.arrayContaining(['繳電費', '餐飲已用 90%']));
    expect(mutations.saveNotifyRule('Member', 'Budget', { audience: 'All', leadDays: null })).toBe('只有管理者可以修改誰收到通知');
    d.run(mutations.saveNotifyRule('Admin', 'Budget', { audience: 'All', leadDays: null }));
    expect(titles(dad)).toContain('餐飲已用 90%');
    // 到期提前天數改成 1 天 → 2 天後到期的牛奶不再通知
    d.run(mutations.saveNotifyRule('Admin', 'Expiry', { audience: 'All', leadDays: 1 }));
    expect(titles(dad)).not.toContain('牛奶2 天後到期');
  });

  it('全部已讀、明天再提醒、略過，皆可復原', () => {
    const d = home();
    const list = () => myNotifications(d.s, dad, today, now);
    d.run(mutations.markAllRead('dad', list().map((n) => n.key), now));
    expect(list().every((n) => n.read)).toBe(true);
    const n = list().find((x) => x.category === 'Stock')!;
    const prev = statesOf(d.s, 'dad').get(n.key);
    d.run(mutations.notifyState('dad', n.key, { state: 'Snoozed', snoozeUntil: '2999-01-01T00:00:00Z', readAt: null }));
    expect(list().some((x) => x.key === n.key)).toBe(false);
    d.run(mutations.revertNotify('dad', n.key, prev));
    expect(list().find((x) => x.key === n.key)!.read).toBe(true);
    d.run(mutations.notifyState('dad', n.key, { state: 'Dismissed' }));
    expect(list().some((x) => x.key === n.key)).toBe(false);
    // 另一位成員不受影響
    expect(myNotifications(d.s, mom, today, now).some((x) => x.key === n.key)).toBe(true);
  });

  it('主要動作：標記已用完寫入庫存異動，復原後庫存回來', () => {
    const d = home();
    const n = myNotifications(d.s, dad, today, now).find((x) => x.category === 'Expiry')!;
    const r = runNotifyAction(d.s, n, 'dad', (m) => d.run(m), { push: jest.fn() });
    if (typeof r === 'string') throw new Error(r);
    expect(r.message).toBe('已標記「牛奶」用完');
    expect(itemViews(d.s).find((i) => i.name === '牛奶')!.stock).toBe(0);
    expect(candidates(d.s, rulesOf(d.s), today).some((c) => c.category === 'Expiry')).toBe(false);
    d.run(r.undo!);
    expect(itemViews(d.s).find((i) => i.name === '牛奶')!.stock).toBe(2);
  });

  it('主要動作：完成待辦後下一次另成一則', () => {
    const d = home();
    const n = myNotifications(d.s, mom, today, now).find((x) => x.category === 'Todo')!;
    const r = runNotifyAction(d.s, n, 'mom', (m) => d.run(m), { push: jest.fn() });
    if (typeof r === 'string') throw new Error(r);
    expect(myNotifications(d.s, mom, today, now).some((x) => x.category === 'Todo')).toBe(false);
    d.run(r.undo!);
    expect(myNotifications(d.s, mom, today, now).some((x) => x.key === n.key)).toBe(true);
  });

  it('主要動作：完成保養推算下次日期，復原回到原本排程', () => {
    const d = home();
    const a = d.run(mutations.createAsset({ name: '冷氣', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: null }));
    d.run(mutations.addSchedule(a.assetId, { title: '清洗濾網', intervalDays: 90, startFrom: addDays(today, -88) }));
    const n = myNotifications(d.s, dad, today, now).find((x) => x.category === 'Maintenance')!;
    expect(n.title).toBe('冷氣：清洗濾網');
    const r = runNotifyAction(d.s, n, 'dad', (m) => d.run(m), { push: jest.fn() });
    if (typeof r === 'string') throw new Error(r);
    expect(r.message).toContain(addDays(today, 90).replace(/-/g, '/'));
    expect(candidates(d.s, rulesOf(d.s), today).some((c) => c.category === 'Maintenance')).toBe(false);
    d.run(r.undo!);
    expect(myNotifications(d.s, dad, today, now).some((x) => x.key === n.key)).toBe(true);
  });

  it('設備保固：到期前 30 天提醒並附上憑證狀況；不再提醒、已丟棄、超過 30 天的不提醒；點開設備頁', () => {
    const d = home();
    const a = d.run(mutations.createAsset({ name: '洗衣機', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: addDays(today, 20) }));
    d.run(mutations.createAsset({ name: '電視', tags: [], locationId: null, serialNumber: null, purchaseDate: null, warrantyUntil: addDays(today, 45) }));
    const wty = () => myNotifications(d.s, dad, today, now).filter((x) => x.key.startsWith('wty:'));
    expect(wty().map((n) => n.title)).toEqual(['洗衣機：保固 20 天後到期']);
    expect(wty()[0].body).toContain('憑證缺 3 項');
    const push = jest.fn();
    runNotifyAction(d.s, wty()[0], 'dad', (m) => d.run(m), { push });
    expect(push).toHaveBeenCalledWith(`/asset/${a.itemId}`);
    const asset = itemViews(d.s).find((i) => i.name === '洗衣機')!.asset!;
    d.run(mutations.assetEvent(d.s, asset, { type: 'Dispose', eventDate: today, description: '' }));
    expect(wty()).toEqual([]);
  });

  it('導頁類動作不寫資料', () => {
    const d = home();
    const push = jest.fn();
    // 已在採購清單的庫存不足：開清單（#109 還沒加入的改為「加入採購清單」）
    const tissue = itemViews(d.s).find((i) => i.name === '衛生紙')!;
    expect(myNotifications(d.s, dad, today, now).find((x) => x.category === 'Stock')!.action).toBe('addShopping');
    d.run(mutations.addShopping({ itemId: tissue.id, name: '衛生紙', quantity: 4, unit: '包' }));
    const n = myNotifications(d.s, dad, today, now).find((x) => x.category === 'Stock')!;
    expect(runNotifyAction(d.s, n, 'dad', () => { throw new Error('不應寫入'); }, { push })).toMatchObject({ done: false });
    expect(push).toHaveBeenCalledWith('/shopping');
  });

  it('時間格式與勿擾需成對', () => {
    expect(mutations.saveNotifySettings('dad', { quietFrom: '25:00', quietTo: '07:00', digestTime: '08:00' })).toBe('時間格式應為 HH:MM');
    expect(mutations.saveNotifySettings('dad', { quietFrom: '22:00', quietTo: null, digestTime: '08:00' })).toBe('勿擾時段需同時設定開始與結束');
  });
});
